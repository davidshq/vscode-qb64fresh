/**
 * QB64Fresh VSCode Extension
 *
 * This extension connects to the qb64fresh-lsp language server to provide
 * IDE features for BASIC files: diagnostics, hover information, and more.
 * It also provides build and run commands for QB64Fresh programs.
 */

import * as path from "path";
import * as fs from "fs";
import { execFile } from "child_process";
import {
  Severity,
  convertSeverity as convertSeverityUtil,
  parseCompilerOutput,
  clampLine,
  extractJsonArray,
  parseLinterJson,
} from "./utils";
import {
  workspace,
  ExtensionContext,
  window,
  commands,
  Uri,
  Terminal,
  languages,
  TextDocument,
  TextEdit,
  Range,
  DocumentFormattingEditProvider,
  DocumentRangeFormattingEditProvider,
  FormattingOptions,
  CancellationToken,
  Diagnostic,
  DiagnosticCollection,
  DiagnosticSeverity,
  Position,
  CodeActionProvider,
  CodeAction,
  CodeActionKind,
  WorkspaceEdit,
  OutputChannel,
  StatusBarItem,
  StatusBarAlignment,
  Task,
  TaskDefinition,
  TaskProvider,
  TaskScope,
  TaskGroup,
  TaskPanelKind,
  TaskRevealKind,
  ShellExecution,
  tasks,
} from "vscode";
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  TransportKind,
} from "vscode-languageclient/node";

// Constants
const MAX_BUFFER_SIZE = 10 * 1024 * 1024; // 10 MB
const LINT_DEBOUNCE_MS = 500;
const SIBLING_PROJECT_DIR = "QB64Fresh";

// Global state
let client: LanguageClient | undefined;
let outputTerminal: Terminal | undefined;
let lintDiagnostics: DiagnosticCollection;
let buildDiagnostics: DiagnosticCollection;
let lintOnTypeTimer: NodeJS.Timeout | undefined;
let outputChannel: OutputChannel;
let statusBarItem: StatusBarItem;

/**
 * Logging utilities for consistent error handling.
 * - log(): Debug info to output channel only
 * - logError(): Errors to output channel (for internal/recoverable errors)
 * - showError(): User-facing errors (shows message AND logs)
 * - showWarning(): User-facing warnings (shows message AND logs)
 */
function log(message: string): void {
  outputChannel.appendLine(`[INFO] ${message}`);
}

function logError(message: string, error?: unknown): void {
  const errorDetail = error instanceof Error ? error.message : String(error ?? "");
  outputChannel.appendLine(`[ERROR] ${message}${errorDetail ? `: ${errorDetail}` : ""}`);
}

function showError(message: string, error?: unknown): void {
  logError(message, error);
  const errorDetail = error instanceof Error ? error.message : String(error ?? "");
  window.showErrorMessage(errorDetail ? `${message}: ${errorDetail}` : message);
}

function showWarning(message: string): void {
  outputChannel.appendLine(`[WARN] ${message}`);
  window.showWarningMessage(message);
}

/**
 * Check if the workspace is trusted for running code.
 * Shows a warning message if not trusted.
 * @returns true if trusted, false otherwise
 */
function requireTrustedWorkspace(operation: string): boolean {
  if (workspace.isTrusted) {
    return true;
  }

  log(`Blocked ${operation} in untrusted workspace`);
  window.showWarningMessage(
    `Cannot ${operation} in an untrusted workspace. ` +
    `Open the Command Palette and run "Workspaces: Manage Workspace Trust" to trust this folder.`
  );
  return false;
}

/**
 * Tool availability status for the status bar.
 */
interface ToolStatus {
  lsp: boolean;
  compiler: boolean;
  formatter: boolean;
  linter: boolean;
}

/**
 * Check which tools are available and update the status bar.
 */
function updateStatusBar(context: ExtensionContext): void {
  // Check workspace trust first
  if (!workspace.isTrusted) {
    statusBarItem.text = "$(shield) QB64Fresh: Untrusted";
    statusBarItem.tooltip = "Workspace is not trusted. Build and Run commands are disabled.\nClick to manage workspace trust.";
    statusBarItem.command = "workbench.action.manageTrust";
    statusBarItem.show();
    return;
  }

  // Restore default command
  statusBarItem.command = "qb64fresh.showToolStatus";

  const status: ToolStatus = {
    lsp: false,
    compiler: false,
    formatter: false,
    linter: false,
  };

  // Check each tool
  const lspPath = findServerPath(context);
  status.lsp = lspPath ? binaryExistsInPath(lspPath) : false;

  const compilerPath = findCompilerPath(context);
  status.compiler = compilerPath ? binaryExistsInPath(compilerPath) : false;

  const formatterPath = findFormatterPath(context);
  status.formatter = formatterPath ? binaryExistsInPath(formatterPath) : false;

  const linterPath = findLinterPath(context);
  status.linter = linterPath ? binaryExistsInPath(linterPath) : false;

  // Build status text
  const tools: string[] = [];
  if (status.lsp) tools.push("LSP");
  if (status.compiler) tools.push("Build");
  if (status.formatter) tools.push("Fmt");
  if (status.linter) tools.push("Lint");

  if (tools.length === 0) {
    statusBarItem.text = "$(warning) QB64Fresh: No tools";
    statusBarItem.tooltip = "No QB64Fresh tools found. Run `cargo build` in the QB64Fresh directory.";
  } else if (tools.length < 4) {
    statusBarItem.text = `$(check) QB64Fresh: ${tools.join(", ")}`;
    statusBarItem.tooltip = `Available: ${tools.join(", ")}\nMissing: ${
      ["LSP", "Build", "Fmt", "Lint"].filter((t) => !tools.includes(t)).join(", ") || "none"
    }`;
  } else {
    statusBarItem.text = "$(check) QB64Fresh";
    statusBarItem.tooltip = "All tools available: LSP, Compiler, Formatter, Linter";
  }

  statusBarItem.show();
}

/**
 * Gets the platform-specific binary name (adds .exe on Windows).
 */
function getBinaryName(baseName: string): string {
  return process.platform === "win32" ? `${baseName}.exe` : baseName;
}

/**
 * Checks if a binary file exists, accounting for Windows .exe extension.
 */
function binaryFileExists(binaryPath: string): boolean {
  if (fs.existsSync(binaryPath)) {
    return true;
  }
  // On Windows, also check with .exe extension
  if (process.platform === "win32" && fs.existsSync(binaryPath + ".exe")) {
    return true;
  }
  return false;
}

/**
 * Finds a QB64Fresh binary by name.
 *
 * Search order:
 * 1. User-configured path in settings
 * 2. Sibling QB64Fresh project debug build
 * 3. Sibling QB64Fresh project release build
 * 4. System PATH
 *
 * @param context - Extension context for finding paths
 * @param binaryName - Name of the binary (e.g., "qb64fresh-lsp")
 * @param configKey - Settings key for user-configured path (e.g., "serverPath")
 * @param displayName - Human-readable name for warning messages
 */
function findBinaryPath(
  context: ExtensionContext,
  binaryName: string,
  configKey: string,
  displayName: string
): string | undefined {
  // 1. Check user configuration
  const config = workspace.getConfiguration("qb64fresh");
  const configuredPath = config.get<string>(configKey);
  if (configuredPath && configuredPath.trim() !== "") {
    if (binaryFileExists(configuredPath)) {
      return configuredPath;
    }
    showWarning(`Configured ${displayName} path not found: ${configuredPath}`);
  }

  const extensionDir = context.extensionPath;

  // 2. Check sibling QB64Fresh project (debug build)
  const siblingDebug = path.join(
    extensionDir,
    "..",
    SIBLING_PROJECT_DIR,
    "target",
    "debug",
    getBinaryName(binaryName)
  );
  if (binaryFileExists(siblingDebug)) {
    return siblingDebug;
  }

  // 3. Check sibling QB64Fresh project (release build)
  const siblingRelease = path.join(
    extensionDir,
    "..",
    SIBLING_PROJECT_DIR,
    "target",
    "release",
    getBinaryName(binaryName)
  );
  if (binaryFileExists(siblingRelease)) {
    return siblingRelease;
  }

  // 4. Fall back to PATH (just return the name, let the OS find it)
  return binaryName;
}

// Convenience wrappers for specific binaries
function findServerPath(context: ExtensionContext): string | undefined {
  return findBinaryPath(context, "qb64fresh-lsp", "serverPath", "qb64fresh-lsp");
}

function findCompilerPath(context: ExtensionContext): string | undefined {
  return findBinaryPath(context, "qb64fresh", "compilerPath", "qb64fresh compiler");
}

function findFormatterPath(context: ExtensionContext): string | undefined {
  return findBinaryPath(context, "qb64fresh-fmt", "formatterPath", "qb64fresh-fmt");
}

/**
 * Build command-line arguments for the formatter based on settings.
 */
function getFormatterArgs(): string[] {
  const config = workspace.getConfiguration("qb64fresh");
  const args: string[] = ["--stdout", "--quiet", "-"];

  // Style preset
  const style = config.get<string>("formatter.style");
  if (style && style !== "default") {
    args.push("--style", style);
  }

  // Keyword case
  const keywordCase = config.get<string>("formatter.keywordCase");
  if (keywordCase && keywordCase !== "upper") {
    args.push("--keyword-case", keywordCase);
  }

  // Indent width
  const indentWidth = config.get<number>("formatter.indentWidth");
  if (indentWidth && indentWidth !== 4) {
    args.push("--indent-width", indentWidth.toString());
  }

  return args;
}

/**
 * Format BASIC source code using the qb64fresh-fmt formatter.
 *
 * @param context - Extension context for finding the formatter binary
 * @param source - Source code to format
 * @returns Formatted source code, or undefined on error
 */
async function formatSource(
  context: ExtensionContext,
  source: string
): Promise<string | undefined> {
  const formatterPath = findFormatterPath(context);
  if (!formatterPath) {
    showError(
      "Could not find qb64fresh-fmt. Please build it with `cargo build -p qb64fresh-fmt` in the QB64Fresh directory."
    );
    return undefined;
  }

  try {
    const args = getFormatterArgs();

    // The formatter reads from stdin when '-' is passed
    // We need to spawn with stdin input
    return await new Promise<string>((resolve, reject) => {
      const proc = execFile(
        formatterPath,
        args,
        { encoding: "utf8", maxBuffer: MAX_BUFFER_SIZE },
        (error: Error | null, stdout: string, stderr: string) => {
          if (error) {
            reject(new Error(stderr || error.message));
          } else {
            resolve(stdout);
          }
        }
      );
      proc.stdin?.write(source);
      proc.stdin?.end();
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showError("Formatting failed", error);
    return undefined;
  }
}

/**
 * Document formatting provider for QB64Fresh BASIC files.
 */
class QB64FreshFormattingProvider implements DocumentFormattingEditProvider {
  constructor(private context: ExtensionContext) {}

  async provideDocumentFormattingEdits(
    document: TextDocument,
    _options: FormattingOptions,
    _token: CancellationToken
  ): Promise<TextEdit[] | undefined> {
    const source = document.getText();
    const formatted = await formatSource(this.context, source);

    if (!formatted || formatted === source) {
      return undefined;
    }

    // Replace the entire document with formatted content
    const fullRange = new Range(
      document.positionAt(0),
      document.positionAt(source.length)
    );
    return [TextEdit.replace(fullRange, formatted)];
  }
}

/**
 * Range formatting provider for QB64Fresh BASIC files.
 * Formats only the selected text (expanded to complete lines).
 */
class QB64FreshRangeFormattingProvider implements DocumentRangeFormattingEditProvider {
  constructor(private context: ExtensionContext) {}

  async provideDocumentRangeFormattingEdits(
    document: TextDocument,
    range: Range,
    _options: FormattingOptions,
    _token: CancellationToken
  ): Promise<TextEdit[] | undefined> {
    // Expand range to complete lines for proper BASIC formatting
    const startLine = range.start.line;
    const endLine = range.end.line;
    const expandedRange = new Range(
      new Position(startLine, 0),
      new Position(endLine, document.lineAt(endLine).text.length)
    );

    const selectedText = document.getText(expandedRange);
    const formatted = await formatSource(this.context, selectedText);

    if (!formatted || formatted === selectedText) {
      return undefined;
    }

    // Remove trailing newline if the original didn't have one
    let result = formatted;
    if (!selectedText.endsWith("\n") && result.endsWith("\n")) {
      result = result.slice(0, -1);
    }

    return [TextEdit.replace(expandedRange, result)];
  }
}

/**
 * Code action provider for QB64Fresh lint diagnostics.
 * Provides quick fixes based on linter suggestions.
 */
class QB64FreshCodeActionProvider implements CodeActionProvider {
  static readonly providedCodeActionKinds = [CodeActionKind.QuickFix];

  provideCodeActions(
    document: TextDocument,
    range: Range,
    context: { diagnostics: readonly Diagnostic[] }
  ): CodeAction[] {
    const actions: CodeAction[] = [];

    for (const diagnostic of context.diagnostics) {
      if (diagnostic.source !== "qb64fresh-lint") {
        continue;
      }

      // Create a quick fix action that shows the suggestion
      const ruleCode = diagnostic.code as string | undefined;

      // Add "Learn more" action for all lint diagnostics
      if (ruleCode) {
        const learnMore = new CodeAction(
          `Learn about '${ruleCode}' rule`,
          CodeActionKind.QuickFix
        );
        learnMore.diagnostics = [diagnostic];
        learnMore.isPreferred = false;
        learnMore.command = {
          title: "Show Rule Info",
          command: "qb64fresh.showRuleInfo",
          arguments: [ruleCode, diagnostic.message],
        };
        actions.push(learnMore);
      }

      // Add rule-specific quick fixes
      switch (ruleCode) {
        case "unused_variable": {
          // Add underscore prefix to mark as intentionally unused
          const varMatch = diagnostic.message.match(/Variable '(\w+)'/);
          if (varMatch) {
            const varName = varMatch[1];
            const fix = new CodeAction(
              `Rename to '_${varName}' (mark as intentionally unused)`,
              CodeActionKind.QuickFix
            );
            fix.diagnostics = [diagnostic];
            // Create workspace edit to rename the variable
            const edit = new WorkspaceEdit();
            edit.replace(document.uri, diagnostic.range, `_${varName}`);
            fix.edit = edit;
            actions.push(fix);
          }
          break;
        }

        case "implicit_variable": {
          // Suggest adding OPTION _EXPLICIT at the top
          const addExplicit = new CodeAction(
            "Add 'OPTION _EXPLICIT' at file start",
            CodeActionKind.QuickFix
          );
          addExplicit.diagnostics = [diagnostic];
          const edit = new WorkspaceEdit();
          edit.insert(
            document.uri,
            new Position(0, 0),
            "OPTION _EXPLICIT\n\n"
          );
          addExplicit.edit = edit;
          actions.push(addExplicit);
          break;
        }

        case "goto_usage":
        case "gosub_usage": {
          // These require manual refactoring, just show suggestion
          const suggestion = new CodeAction(
            "Consider using structured control flow (IF/FOR/WHILE/SUB)",
            CodeActionKind.QuickFix
          );
          suggestion.diagnostics = [diagnostic];
          suggestion.isPreferred = false;
          // No edit - this is informational only
          actions.push(suggestion);
          break;
        }
      }

      // Add "Disable rule for this file" action
      if (ruleCode) {
        const disableRule = new CodeAction(
          `Disable '${ruleCode}' for this file`,
          CodeActionKind.QuickFix
        );
        disableRule.diagnostics = [diagnostic];
        const edit = new WorkspaceEdit();
        // Add a comment at the top to remind about disabling
        // Note: The actual disabling would need linter support for inline comments
        edit.insert(
          document.uri,
          new Position(0, 0),
          `' TODO: Add qb64fresh-lint disable comment when supported\n`
        );
        disableRule.edit = edit;
        actions.push(disableRule);
      }
    }

    return actions;
  }
}

/**
 * Task definition for QB64Fresh build tasks.
 */
interface QB64FreshTaskDefinition extends TaskDefinition {
  type: "qb64fresh";
  task: "build" | "build-run";
  file?: string;
}

/**
 * Task provider for QB64Fresh build tasks.
 * Provides auto-detected build tasks that appear in the task list.
 */
class QB64FreshTaskProvider implements TaskProvider {
  static readonly taskType = "qb64fresh";

  constructor(private context: ExtensionContext) {}

  async provideTasks(): Promise<Task[]> {
    const tasks: Task[] = [];

    // Don't provide tasks for untrusted workspaces
    if (!workspace.isTrusted) {
      return tasks;
    }

    const workspaceFolders = workspace.workspaceFolders;
    if (!workspaceFolders) {
      return tasks;
    }

    // Find all .bas files in workspace
    const basFiles = await workspace.findFiles("**/*.bas", "**/node_modules/**");

    for (const file of basFiles) {
      const relativePath = workspace.asRelativePath(file);

      // Build task
      tasks.push(this.createBuildTask(file, relativePath, false));

      // Build and Run task
      tasks.push(this.createBuildTask(file, relativePath, true));
    }

    return tasks;
  }

  resolveTask(task: Task): Task | undefined {
    const definition = task.definition as QB64FreshTaskDefinition;

    if (definition.type === QB64FreshTaskProvider.taskType && definition.file) {
      const fileUri = Uri.file(definition.file);
      const relativePath = workspace.asRelativePath(fileUri);
      const andRun = definition.task === "build-run";

      return this.createBuildTask(fileUri, relativePath, andRun);
    }

    return undefined;
  }

  private createBuildTask(fileUri: Uri, relativePath: string, andRun: boolean): Task {
    const compilerPath = findCompilerPath(this.context);
    const filePath = fileUri.fsPath;
    const fileDir = path.dirname(filePath);
    const baseName = path.basename(filePath, path.extname(filePath));
    const outputPath = path.join(fileDir, baseName);

    const taskName = andRun
      ? `Build and Run: ${relativePath}`
      : `Build: ${relativePath}`;

    const definition: QB64FreshTaskDefinition = {
      type: QB64FreshTaskProvider.taskType,
      task: andRun ? "build-run" : "build",
      file: filePath,
    };

    // Build the command
    let command: string;
    if (compilerPath) {
      const compiler = compilerPath.includes(" ") ? `"${compilerPath}"` : compilerPath;
      const quotedFile = filePath.includes(" ") ? `"${filePath}"` : filePath;
      const quotedOutput = outputPath.includes(" ") ? `"${outputPath}"` : outputPath;

      command = `${compiler} ${quotedFile} -o ${quotedOutput} --emit-c`;

      if (andRun) {
        const executablePath = process.platform === "win32"
          ? `"${outputPath}.exe"`
          : `"${outputPath}"`;
        command += ` && ${executablePath}`;
      }
    } else {
      command = "echo 'QB64Fresh compiler not found. Run cargo build in the QB64Fresh directory.'";
    }

    const execution = new ShellExecution(command);

    const task = new Task(
      definition,
      TaskScope.Workspace,
      taskName,
      "QB64Fresh",
      execution,
      "$qb64fresh" // Problem matcher
    );

    task.group = andRun ? undefined : TaskGroup.Build;
    task.presentationOptions = {
      reveal: andRun ? TaskRevealKind.Always : TaskRevealKind.Silent,
      panel: TaskPanelKind.Shared,
    };

    return task;
  }
}

function findLinterPath(context: ExtensionContext): string | undefined {
  return findBinaryPath(context, "qb64fresh-lint", "linterPath", "qb64fresh-lint");
}

/**
 * Check if a binary exists and is executable.
 * For PATH-based binaries, searches the PATH environment variable.
 */
function binaryExistsInPath(binaryPath: string): boolean {
  // If it's an absolute path, just check if it exists
  if (path.isAbsolute(binaryPath)) {
    return binaryFileExists(binaryPath);
  }

  // For PATH-based binaries, check common locations
  const pathDirs = (process.env.PATH || "").split(path.delimiter);
  for (const dir of pathDirs) {
    const fullPath = path.join(dir, binaryPath);
    if (binaryFileExists(fullPath)) {
      return true;
    }
  }

  return false;
}

/**
 * Validate tool paths and show warnings for missing tools.
 * Called on extension activation to help users understand what's available.
 */
function validateToolPaths(context: ExtensionContext): void {
  const missingRequired: string[] = [];
  const missingOptional: string[] = [];

  // Check LSP (required for IDE features)
  const lspPath = findServerPath(context);
  if (!lspPath || !binaryExistsInPath(lspPath)) {
    missingRequired.push("qb64fresh-lsp (language server)");
  }

  // Check compiler (required for build)
  const compilerPath = findCompilerPath(context);
  if (!compilerPath || !binaryExistsInPath(compilerPath)) {
    missingRequired.push("qb64fresh (compiler)");
  }

  // Check formatter (optional)
  const formatterPath = findFormatterPath(context);
  if (!formatterPath || !binaryExistsInPath(formatterPath)) {
    missingOptional.push("qb64fresh-fmt (formatter)");
  }

  // Check linter (optional)
  const linterPath = findLinterPath(context);
  if (!linterPath || !binaryExistsInPath(linterPath)) {
    missingOptional.push("qb64fresh-lint (linter)");
  }

  // Show warnings
  if (missingRequired.length > 0) {
    showWarning(
      `QB64Fresh: Missing required tools: ${missingRequired.join(", ")}. ` +
        `Build with \`cargo build\` in the QB64Fresh directory.`
    );
  } else if (missingOptional.length > 0) {
    // Only show optional warning if all required tools are present
    log(`Optional tools not found: ${missingOptional.join(", ")}`);
  }
}

/**
 * Build command-line arguments for the linter based on settings.
 */
function getLinterArgs(filePath: string): string[] {
  const config = workspace.getConfiguration("qb64fresh");
  const args: string[] = ["--format", "json", filePath];

  // Preset
  const preset = config.get<string>("linter.preset");
  if (preset && preset !== "default") {
    args.unshift("--preset", preset);
  }

  // Enable rules
  const enableRules = config.get<string[]>("linter.enableRules") || [];
  for (const rule of enableRules) {
    args.unshift("--enable", rule);
  }

  // Disable rules
  const disableRules = config.get<string[]>("linter.disableRules") || [];
  for (const rule of disableRules) {
    args.unshift("--disable", rule);
  }

  return args;
}

/**
 * JSON diagnostic from the linter.
 */
interface LintDiagnosticJson {
  file: string;
  rule: string;
  severity: string;
  message: string;
  start: number;
  end: number;
  suggestion?: string;
}

/**
 * Convert byte offset to line/column position in a document.
 */
function offsetToPosition(document: TextDocument, offset: number): Position {
  return document.positionAt(offset);
}

/**
 * Convert linter severity to VSCode DiagnosticSeverity.
 * Uses the pure utility function for the mapping logic (testable).
 */
function convertSeverity(severity: string): DiagnosticSeverity {
  // Both enums use same values: 0=Error, 1=Warning, 2=Information, 3=Hint
  return convertSeverityUtil(severity) as unknown as DiagnosticSeverity;
}

/**
 * Lint a document and return VSCode diagnostics.
 *
 * @param context - Extension context for finding the linter binary
 * @param document - Document to lint
 * @returns Array of diagnostics, or undefined on error
 */
async function lintDocument(
  context: ExtensionContext,
  document: TextDocument
): Promise<Diagnostic[] | undefined> {
  const config = workspace.getConfiguration("qb64fresh");
  if (!config.get<boolean>("linter.enabled", true)) {
    return [];
  }

  const linterPath = findLinterPath(context);
  if (!linterPath) {
    // Silently skip if linter not available
    return undefined;
  }

  // Note: We lint the saved file on disk. If the document has unsaved changes,
  // those won't be included in the lint results. This avoids the unexpected
  // side effect of auto-saving the user's document.

  try {
    const args = getLinterArgs(document.uri.fsPath);

    const output = await new Promise<string>((resolve, reject) => {
      execFile(
        linterPath,
        args,
        { encoding: "utf8", maxBuffer: MAX_BUFFER_SIZE },
        (error: Error | null, stdout: string, stderr: string) => {
          // Linter returns non-zero exit code when issues found, but still outputs JSON
          if (stdout) {
            resolve(stdout);
          } else if (error) {
            reject(new Error(stderr || error.message));
          } else {
            resolve("[]");
          }
        }
      );
    });

    // Parse JSON output - extract just the JSON array part (uses testable utility)
    const jsonText = extractJsonArray(output);
    if (!jsonText) {
      return [];
    }

    const parsedDiagnostics = parseLinterJson<LintDiagnosticJson>(jsonText);

    // Convert to VSCode diagnostics
    return parsedDiagnostics.map((ld) => {
      const startPos = offsetToPosition(document, ld.start);
      const endPos = offsetToPosition(document, ld.end);
      const range = new Range(startPos, endPos);

      const diagnostic = new Diagnostic(
        range,
        ld.message,
        convertSeverity(ld.severity)
      );
      diagnostic.source = "qb64fresh-lint";
      diagnostic.code = ld.rule;

      return diagnostic;
    });
  } catch (error) {
    // Log but don't show to user - linter issues shouldn't block the user
    logError("Linting failed", error);
    return undefined;
  }
}

/**
 * Lint all BASIC files in the workspace.
 */
async function lintWorkspace(
  context: ExtensionContext,
  diagnosticCollection: DiagnosticCollection
): Promise<void> {
  const files = await workspace.findFiles("**/*.{bas,bi,bm}");

  await window.withProgress(
    {
      location: { viewId: "explorer" },
      title: "Linting workspace...",
    },
    async () => {
      let totalIssues = 0;

      for (const fileUri of files) {
        const document = await workspace.openTextDocument(fileUri);
        const diagnostics = await lintDocument(context, document);

        if (diagnostics) {
          diagnosticCollection.set(fileUri, diagnostics);
          totalIssues += diagnostics.length;
        }
      }

      window.showInformationMessage(
        `Linting complete: ${files.length} files, ${totalIssues} issues found`
      );
    }
  );
}

/**
 * Parse compiler output for errors and convert to diagnostics.
 * Uses the pure utility function for parsing (testable), then creates VS Code Diagnostics.
 *
 * Compiler output format:
 * - "Parse errors:" or "Semantic errors:" header
 * - "  line N: message" for each error
 */
function parseCompilerErrors(
  output: string,
  document: TextDocument
): Diagnostic[] {
  // Use pure utility function for parsing (testable without VS Code)
  const parsedErrors = parseCompilerOutput(output);

  return parsedErrors.map((error) => {
    // Clamp line number to valid range
    const line = clampLine(error.line, document.lineCount - 1);
    const lineText = document.lineAt(line).text;
    const range = new Range(
      new Position(line, 0),
      new Position(line, lineText.length)
    );

    const diagnostic = new Diagnostic(
      range,
      error.message,
      DiagnosticSeverity.Error
    );
    diagnostic.source = "qb64fresh";

    return diagnostic;
  });
}

/**
 * Build a file and capture errors to the Problems panel.
 *
 * @returns Output path if build succeeded, undefined if failed
 */
async function buildFileWithDiagnostics(
  context: ExtensionContext,
  fileUri?: Uri
): Promise<string | undefined> {
  // Check workspace trust before building
  if (!requireTrustedWorkspace("build")) {
    return undefined;
  }

  const uri = fileUri ?? window.activeTextEditor?.document.uri;
  if (!uri) {
    showError("No BASIC file is open");
    return undefined;
  }

  // Ensure file is saved
  const document = await workspace.openTextDocument(uri);
  if (document.isDirty) {
    await document.save();
  }

  const filePath = uri.fsPath;
  const fileDir = path.dirname(filePath);
  const baseName = path.basename(filePath, path.extname(filePath));
  const outputPath = path.join(fileDir, baseName);

  const compilerPath = findCompilerPath(context);
  if (!compilerPath) {
    showError(
      "Could not find qb64fresh compiler. Please build it with `cargo build` in the QB64Fresh directory."
    );
    return undefined;
  }

  // Clear previous build diagnostics for this file
  buildDiagnostics.delete(uri);

  return window.withProgress(
    {
      location: { viewId: "explorer" },
      title: "Building...",
    },
    async () => {
      try {
        const result = await new Promise<{ stdout: string; stderr: string }>(
          (resolve, reject) => {
            execFile(
              compilerPath,
              [filePath, "-o", outputPath, "--emit-c"],
              { encoding: "utf8", maxBuffer: MAX_BUFFER_SIZE },
              (error, stdout, stderr) => {
                // Always resolve - we'll check the output for errors
                resolve({ stdout: stdout || "", stderr: stderr || "" });
              }
            );
          }
        );

        const output = result.stdout + result.stderr;

        // Check for errors in output
        if (
          output.includes("Parse errors:") ||
          output.includes("Semantic errors:")
        ) {
          const diagnostics = parseCompilerErrors(output, document);
          buildDiagnostics.set(uri, diagnostics);

          showError(
            `Build failed with ${diagnostics.length} error${diagnostics.length === 1 ? "" : "s"}`
          );
          return undefined;
        }

        // Build succeeded
        log("Build succeeded");
        window.showInformationMessage("Build succeeded");
        return outputPath;
      } catch (error) {
        showError("Build failed", error);
        return undefined;
      }
    }
  );
}

/**
 * Gets or creates the output terminal for running programs.
 */
function getTerminal(): Terminal {
  if (outputTerminal && outputTerminal.exitStatus === undefined) {
    return outputTerminal;
  }
  outputTerminal = window.createTerminal("QB64Fresh");
  return outputTerminal;
}

/**
 * Runs a compiled executable.
 *
 * @param executablePath - Path to the executable to run
 */
function runExecutable(executablePath: string): void {
  const terminal = getTerminal();
  terminal.show();

  // Run the executable
  // On Windows, the extension would be .exe, but qb64fresh should handle that
  if (process.platform === "win32") {
    terminal.sendText(`"${executablePath}.exe"`);
  } else {
    terminal.sendText(`"${executablePath}"`);
  }
}

export function activate(context: ExtensionContext) {
  // Create output channel for logging
  outputChannel = window.createOutputChannel("QB64Fresh");
  context.subscriptions.push(outputChannel);

  log("QB64Fresh extension activating...");

  // Create status bar item
  statusBarItem = window.createStatusBarItem(StatusBarAlignment.Right, 100);
  statusBarItem.command = "qb64fresh.showToolStatus";
  context.subscriptions.push(statusBarItem);

  // Register command to show tool status details
  const showToolStatusCommand = commands.registerCommand(
    "qb64fresh.showToolStatus",
    () => {
      outputChannel.show();
    }
  );
  context.subscriptions.push(showToolStatusCommand);

  // Update status bar (also validates tool paths)
  updateStatusBar(context);

  // Listen for workspace trust changes
  context.subscriptions.push(
    workspace.onDidGrantWorkspaceTrust(() => {
      log("Workspace trust granted");
      updateStatusBar(context);
    })
  );

  // Validate tool paths and show warnings for missing tools
  validateToolPaths(context);

  const serverPath = findServerPath(context);

  if (!serverPath) {
    showError(
      "Could not find qb64fresh-lsp. Please build it with `cargo build` in the QB64Fresh directory."
    );
    return;
  }

  // Server options: run the LSP binary
  const serverOptions: ServerOptions = {
    run: {
      command: serverPath,
      transport: TransportKind.stdio,
    },
    debug: {
      command: serverPath,
      transport: TransportKind.stdio,
    },
  };

  // Client options: which documents to sync
  const clientOptions: LanguageClientOptions = {
    // Register for BASIC files
    documentSelector: [{ scheme: "file", language: "qb64fresh" }],
    synchronize: {
      // Notify the server about file changes to .bas files
      fileEvents: workspace.createFileSystemWatcher("**/*.{bas,bi,bm}"),
    },
  };

  // Create and start the client
  client = new LanguageClient(
    "qb64fresh",
    "QB64Fresh Language Server",
    serverOptions,
    clientOptions
  );

  // Start the client (also starts the server)
  client.start();

  // Register document formatting provider
  const formattingProvider = new QB64FreshFormattingProvider(context);
  context.subscriptions.push(
    languages.registerDocumentFormattingEditProvider(
      { scheme: "file", language: "qb64fresh" },
      formattingProvider
    )
  );

  // Register range formatting provider (for formatting selections)
  const rangeFormattingProvider = new QB64FreshRangeFormattingProvider(context);
  context.subscriptions.push(
    languages.registerDocumentRangeFormattingEditProvider(
      { scheme: "file", language: "qb64fresh" },
      rangeFormattingProvider
    )
  );

  // Register task provider for build tasks
  const taskProvider = new QB64FreshTaskProvider(context);
  context.subscriptions.push(
    tasks.registerTaskProvider(QB64FreshTaskProvider.taskType, taskProvider)
  );

  // Register code action provider for lint quick fixes
  const codeActionProvider = new QB64FreshCodeActionProvider();
  context.subscriptions.push(
    languages.registerCodeActionsProvider(
      { scheme: "file", language: "qb64fresh" },
      codeActionProvider,
      {
        providedCodeActionKinds: QB64FreshCodeActionProvider.providedCodeActionKinds,
      }
    )
  );

  // Register show rule info command (used by code actions)
  const showRuleInfoCommand = commands.registerCommand(
    "qb64fresh.showRuleInfo",
    (rule: string, message: string) => {
      window.showInformationMessage(
        `Lint rule '${rule}': ${message}\n\nConfigure in settings: qb64fresh.linter.disableRules`
      );
    }
  );
  context.subscriptions.push(showRuleInfoCommand);

  // Register format document command (explicit command in addition to Format Document)
  const formatCommand = commands.registerCommand(
    "qb64fresh.formatDocument",
    async () => {
      const editor = window.activeTextEditor;
      if (!editor || editor.document.languageId !== "qb64fresh") {
        showError("No QB64Fresh BASIC file is active");
        return;
      }

      const source = editor.document.getText();
      const formatted = await formatSource(context, source);

      if (formatted && formatted !== source) {
        const fullRange = new Range(
          editor.document.positionAt(0),
          editor.document.positionAt(source.length)
        );
        await editor.edit((editBuilder) => {
          editBuilder.replace(fullRange, formatted);
        });
        window.showInformationMessage("Document formatted");
      } else if (formatted === source) {
        window.showInformationMessage("Document already formatted");
      }
    }
  );
  context.subscriptions.push(formatCommand);

  // Create diagnostics collections
  lintDiagnostics = languages.createDiagnosticCollection("qb64fresh-lint");
  context.subscriptions.push(lintDiagnostics);

  buildDiagnostics = languages.createDiagnosticCollection("qb64fresh-build");
  context.subscriptions.push(buildDiagnostics);

  // Register lint document command
  const lintCommand = commands.registerCommand(
    "qb64fresh.lintDocument",
    async () => {
      const editor = window.activeTextEditor;
      if (!editor || editor.document.languageId !== "qb64fresh") {
        showError("No QB64Fresh BASIC file is active");
        return;
      }

      const diagnostics = await lintDocument(context, editor.document);
      if (diagnostics) {
        lintDiagnostics.set(editor.document.uri, diagnostics);
        if (diagnostics.length === 0) {
          window.showInformationMessage("No lint issues found");
        } else {
          window.showInformationMessage(
            `Found ${diagnostics.length} lint issue${diagnostics.length === 1 ? "" : "s"}`
          );
        }
      }
    }
  );
  context.subscriptions.push(lintCommand);

  // Register lint workspace command
  const lintWorkspaceCommand = commands.registerCommand(
    "qb64fresh.lintWorkspace",
    async () => {
      await lintWorkspace(context, lintDiagnostics);
    }
  );
  context.subscriptions.push(lintWorkspaceCommand);

  // Format on save if enabled (runs before save completes)
  const formatOnSaveDisposable = workspace.onWillSaveTextDocument((event) => {
    if (event.document.languageId !== "qb64fresh") {
      return;
    }

    const config = workspace.getConfiguration("qb64fresh");
    if (!config.get<boolean>("formatOnSave", false)) {
      return;
    }

    // Use waitUntil to apply edits before save
    event.waitUntil(
      (async () => {
        const source = event.document.getText();
        const formatted = await formatSource(context, source);

        if (formatted && formatted !== source) {
          const fullRange = new Range(
            event.document.positionAt(0),
            event.document.positionAt(source.length)
          );
          return [TextEdit.replace(fullRange, formatted)];
        }
        return [];
      })()
    );
  });
  context.subscriptions.push(formatOnSaveDisposable);

  // Lint on save if enabled
  const onSaveDisposable = workspace.onDidSaveTextDocument(async (document) => {
    if (document.languageId !== "qb64fresh") {
      return;
    }

    const config = workspace.getConfiguration("qb64fresh");
    if (!config.get<boolean>("linter.lintOnSave", true)) {
      return;
    }

    const diagnostics = await lintDocument(context, document);
    if (diagnostics) {
      lintDiagnostics.set(document.uri, diagnostics);
    }
  });
  context.subscriptions.push(onSaveDisposable);

  // Clear diagnostics when document is closed
  const onCloseDisposable = workspace.onDidCloseTextDocument((document) => {
    lintDiagnostics.delete(document.uri);
    buildDiagnostics.delete(document.uri);
  });
  context.subscriptions.push(onCloseDisposable);

  // Clear build diagnostics when document changes (stale errors)
  // Also handle lint on type if enabled
  const onChangeDisposable = workspace.onDidChangeTextDocument((event) => {
    if (event.document.languageId !== "qb64fresh") {
      return;
    }

    // Always clear build diagnostics when the document changes
    // (the errors are now stale since the code changed)
    buildDiagnostics.delete(event.document.uri);

    // Lint on type if enabled (debounced)
    const config = workspace.getConfiguration("qb64fresh");
    if (config.get<boolean>("linter.lintOnType", false)) {
      // Clear existing timer
      if (lintOnTypeTimer) {
        clearTimeout(lintOnTypeTimer);
      }

      // Debounce: wait 500ms after last keystroke before linting
      const documentToLint = event.document;
      lintOnTypeTimer = setTimeout(async () => {
        // Check if document is still open before linting
        if (documentToLint.isClosed) {
          return;
        }
        const diagnostics = await lintDocument(context, documentToLint);
        if (diagnostics) {
          lintDiagnostics.set(documentToLint.uri, diagnostics);
        }
      }, LINT_DEBOUNCE_MS);
    }
  });
  context.subscriptions.push(onChangeDisposable);

  // Register build command
  const buildCommand = commands.registerCommand(
    "qb64fresh.build",
    async (fileUri?: Uri) => {
      await buildFileWithDiagnostics(context, fileUri);
    }
  );
  context.subscriptions.push(buildCommand);

  // Register run command
  const runCommand = commands.registerCommand(
    "qb64fresh.run",
    async (fileUri?: Uri) => {
      // Check workspace trust before running executables
      if (!requireTrustedWorkspace("run executables")) {
        return;
      }

      const uri = fileUri ?? window.activeTextEditor?.document.uri;
      if (!uri) {
        showError("No BASIC file is open");
        return;
      }
      const filePath = uri.fsPath;
      const fileDir = path.dirname(filePath);
      const baseName = path.basename(filePath, path.extname(filePath));
      const outputPath = path.join(fileDir, baseName);

      // Check if executable exists before running
      const executablePath =
        process.platform === "win32" ? outputPath + ".exe" : outputPath;
      if (!fs.existsSync(executablePath)) {
        showError(`Executable not found: ${executablePath}. Run "Build" first.`);
        return;
      }

      runExecutable(outputPath);
    }
  );
  context.subscriptions.push(runCommand);

  // Register build and run command
  const buildAndRunCommand = commands.registerCommand(
    "qb64fresh.buildAndRun",
    async (fileUri?: Uri) => {
      const outputPath = await buildFileWithDiagnostics(context, fileUri);
      if (outputPath) {
        // Build succeeded, run the executable
        runExecutable(outputPath);
      }
    }
  );
  context.subscriptions.push(buildAndRunCommand);

  log("QB64Fresh extension activated");
}

export function deactivate(): Thenable<void> | undefined {
  // Clean up lint on type timer
  if (lintOnTypeTimer) {
    clearTimeout(lintOnTypeTimer);
    lintOnTypeTimer = undefined;
  }

  if (!client) {
    return undefined;
  }
  return client.stop();
}
