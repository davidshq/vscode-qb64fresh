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
} from "vscode";
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  TransportKind,
} from "vscode-languageclient/node";

let client: LanguageClient | undefined;
let outputTerminal: Terminal | undefined;
let lintDiagnostics: DiagnosticCollection;
let buildDiagnostics: DiagnosticCollection;
let lintOnTypeTimer: NodeJS.Timeout | undefined;

/**
 * Finds the qb64fresh-lsp binary.
 *
 * Search order:
 * 1. User-configured path in settings
 * 2. Sibling QB64Fresh project debug build
 * 3. Sibling QB64Fresh project release build
 * 4. System PATH
 */
function findServerPath(context: ExtensionContext): string | undefined {
  // 1. Check user configuration
  const config = workspace.getConfiguration("qb64fresh");
  const configuredPath = config.get<string>("serverPath");
  if (configuredPath && configuredPath.trim() !== "") {
    if (fs.existsSync(configuredPath)) {
      return configuredPath;
    }
    window.showWarningMessage(
      `Configured qb64fresh-lsp path not found: ${configuredPath}`
    );
  }

  // 2. Check sibling QB64Fresh project (debug build)
  const extensionDir = context.extensionPath;
  const siblingDebug = path.join(
    extensionDir,
    "..",
    "QB64Fresh",
    "target",
    "debug",
    "qb64fresh-lsp"
  );
  if (fs.existsSync(siblingDebug)) {
    return siblingDebug;
  }

  // 3. Check sibling QB64Fresh project (release build)
  const siblingRelease = path.join(
    extensionDir,
    "..",
    "QB64Fresh",
    "target",
    "release",
    "qb64fresh-lsp"
  );
  if (fs.existsSync(siblingRelease)) {
    return siblingRelease;
  }

  // 4. Fall back to PATH (just return the name, let the OS find it)
  return "qb64fresh-lsp";
}

/**
 * Finds the qb64fresh compiler binary.
 *
 * Search order:
 * 1. User-configured path in settings
 * 2. Sibling QB64Fresh project debug build
 * 3. Sibling QB64Fresh project release build
 * 4. System PATH
 */
function findCompilerPath(context: ExtensionContext): string | undefined {
  // 1. Check user configuration
  const config = workspace.getConfiguration("qb64fresh");
  const configuredPath = config.get<string>("compilerPath");
  if (configuredPath && configuredPath.trim() !== "") {
    if (fs.existsSync(configuredPath)) {
      return configuredPath;
    }
    window.showWarningMessage(
      `Configured qb64fresh compiler path not found: ${configuredPath}`
    );
  }

  // 2. Check sibling QB64Fresh project (debug build)
  const extensionDir = context.extensionPath;
  const siblingDebug = path.join(
    extensionDir,
    "..",
    "QB64Fresh",
    "target",
    "debug",
    "qb64fresh"
  );
  if (fs.existsSync(siblingDebug)) {
    return siblingDebug;
  }

  // 3. Check sibling QB64Fresh project (release build)
  const siblingRelease = path.join(
    extensionDir,
    "..",
    "QB64Fresh",
    "target",
    "release",
    "qb64fresh"
  );
  if (fs.existsSync(siblingRelease)) {
    return siblingRelease;
  }

  // 4. Fall back to PATH (just return the name, let the OS find it)
  return "qb64fresh";
}

/**
 * Finds the qb64fresh-fmt formatter binary.
 *
 * Search order:
 * 1. User-configured path in settings
 * 2. Sibling QB64Fresh project debug build
 * 3. Sibling QB64Fresh project release build
 * 4. System PATH
 */
function findFormatterPath(context: ExtensionContext): string | undefined {
  // 1. Check user configuration
  const config = workspace.getConfiguration("qb64fresh");
  const configuredPath = config.get<string>("formatterPath");
  if (configuredPath && configuredPath.trim() !== "") {
    if (fs.existsSync(configuredPath)) {
      return configuredPath;
    }
    window.showWarningMessage(
      `Configured qb64fresh-fmt path not found: ${configuredPath}`
    );
  }

  // 2. Check sibling QB64Fresh project (debug build)
  const extensionDir = context.extensionPath;
  const siblingDebug = path.join(
    extensionDir,
    "..",
    "QB64Fresh",
    "target",
    "debug",
    "qb64fresh-fmt"
  );
  if (fs.existsSync(siblingDebug)) {
    return siblingDebug;
  }

  // 3. Check sibling QB64Fresh project (release build)
  const siblingRelease = path.join(
    extensionDir,
    "..",
    "QB64Fresh",
    "target",
    "release",
    "qb64fresh-fmt"
  );
  if (fs.existsSync(siblingRelease)) {
    return siblingRelease;
  }

  // 4. Fall back to PATH (just return the name, let the OS find it)
  return "qb64fresh-fmt";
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
    window.showErrorMessage(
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
        { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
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
    window.showErrorMessage(`Formatting failed: ${message}`);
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
 * Finds the qb64fresh-lint linter binary.
 *
 * Search order:
 * 1. User-configured path in settings
 * 2. Sibling QB64Fresh project debug build
 * 3. Sibling QB64Fresh project release build
 * 4. System PATH
 */
function findLinterPath(context: ExtensionContext): string | undefined {
  // 1. Check user configuration
  const config = workspace.getConfiguration("qb64fresh");
  const configuredPath = config.get<string>("linterPath");
  if (configuredPath && configuredPath.trim() !== "") {
    if (fs.existsSync(configuredPath)) {
      return configuredPath;
    }
    window.showWarningMessage(
      `Configured qb64fresh-lint path not found: ${configuredPath}`
    );
  }

  // 2. Check sibling QB64Fresh project (debug build)
  const extensionDir = context.extensionPath;
  const siblingDebug = path.join(
    extensionDir,
    "..",
    "QB64Fresh",
    "target",
    "debug",
    "qb64fresh-lint"
  );
  if (fs.existsSync(siblingDebug)) {
    return siblingDebug;
  }

  // 3. Check sibling QB64Fresh project (release build)
  const siblingRelease = path.join(
    extensionDir,
    "..",
    "QB64Fresh",
    "target",
    "release",
    "qb64fresh-lint"
  );
  if (fs.existsSync(siblingRelease)) {
    return siblingRelease;
  }

  // 4. Fall back to PATH (just return the name, let the OS find it)
  return "qb64fresh-lint";
}

/**
 * Check if a binary exists and is executable.
 * For PATH-based binaries, attempts to run with --version.
 */
function binaryExists(binaryPath: string): boolean {
  // If it's an absolute path, just check if it exists
  if (path.isAbsolute(binaryPath)) {
    return fs.existsSync(binaryPath);
  }

  // For PATH-based binaries, check common locations
  const pathDirs = (process.env.PATH || "").split(path.delimiter);
  for (const dir of pathDirs) {
    const fullPath = path.join(dir, binaryPath);
    if (fs.existsSync(fullPath)) {
      return true;
    }
    // On Windows, check with .exe extension
    if (process.platform === "win32" && fs.existsSync(fullPath + ".exe")) {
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
  if (!lspPath || !binaryExists(lspPath)) {
    missingRequired.push("qb64fresh-lsp (language server)");
  }

  // Check compiler (required for build)
  const compilerPath = findCompilerPath(context);
  if (!compilerPath || !binaryExists(compilerPath)) {
    missingRequired.push("qb64fresh (compiler)");
  }

  // Check formatter (optional)
  const formatterPath = findFormatterPath(context);
  if (!formatterPath || !binaryExists(formatterPath)) {
    missingOptional.push("qb64fresh-fmt (formatter)");
  }

  // Check linter (optional)
  const linterPath = findLinterPath(context);
  if (!linterPath || !binaryExists(linterPath)) {
    missingOptional.push("qb64fresh-lint (linter)");
  }

  // Show warnings
  if (missingRequired.length > 0) {
    window.showWarningMessage(
      `QB64Fresh: Missing required tools: ${missingRequired.join(", ")}. ` +
        `Build with \`cargo build\` in the QB64Fresh directory.`
    );
  } else if (missingOptional.length > 0) {
    // Only show optional warning if all required tools are present
    window.showInformationMessage(
      `QB64Fresh: Optional tools not found: ${missingOptional.join(", ")}. ` +
        `Build with \`cargo build -p <tool-name>\` to enable.`
    );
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
 */
function convertSeverity(severity: string): DiagnosticSeverity {
  switch (severity.toLowerCase()) {
    case "error":
      return DiagnosticSeverity.Error;
    case "warning":
      return DiagnosticSeverity.Warning;
    case "hint":
      return DiagnosticSeverity.Hint;
    default:
      return DiagnosticSeverity.Information;
  }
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

  // Save document if dirty to lint the actual file
  if (document.isDirty) {
    await document.save();
  }

  try {
    const args = getLinterArgs(document.uri.fsPath);

    const output = await new Promise<string>((resolve, reject) => {
      execFile(
        linterPath,
        args,
        { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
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

    // Parse JSON output - extract just the JSON array part
    const jsonMatch = output.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      return [];
    }

    const lintDiagnostics: LintDiagnosticJson[] = JSON.parse(jsonMatch[0]);

    // Convert to VSCode diagnostics
    return lintDiagnostics.map((ld) => {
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
    // Silently fail - linter issues shouldn't block the user
    console.error("Linting failed:", error);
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
 *
 * Compiler output format:
 * - "Parse errors:" or "Semantic errors:" header
 * - "  line N: message" for each error
 */
function parseCompilerErrors(
  output: string,
  document: TextDocument
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  // Match error lines: "  line N: message"
  const errorRegex = /^\s*line\s+(\d+):\s*(.+)$/gm;
  let match;

  while ((match = errorRegex.exec(output)) !== null) {
    const lineNum = parseInt(match[1], 10) - 1; // Convert to 0-based
    const message = match[2];

    // Clamp line number to valid range
    const line = Math.max(0, Math.min(lineNum, document.lineCount - 1));
    const lineText = document.lineAt(line).text;
    const range = new Range(
      new Position(line, 0),
      new Position(line, lineText.length)
    );

    const diagnostic = new Diagnostic(
      range,
      message,
      DiagnosticSeverity.Error
    );
    diagnostic.source = "qb64fresh";

    diagnostics.push(diagnostic);
  }

  return diagnostics;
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
  const uri = fileUri ?? window.activeTextEditor?.document.uri;
  if (!uri) {
    window.showErrorMessage("No BASIC file is open");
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
    window.showErrorMessage(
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
              { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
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

          window.showErrorMessage(
            `Build failed with ${diagnostics.length} error${diagnostics.length === 1 ? "" : "s"}`
          );
          return undefined;
        }

        // Build succeeded
        window.showInformationMessage("Build succeeded");
        return outputPath;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        window.showErrorMessage(`Build failed: ${message}`);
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
  // Validate tool paths and show warnings for missing tools
  validateToolPaths(context);

  const serverPath = findServerPath(context);

  if (!serverPath) {
    window.showErrorMessage(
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
        window.showErrorMessage("No QB64Fresh BASIC file is active");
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
        window.showErrorMessage("No QB64Fresh BASIC file is active");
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
      lintOnTypeTimer = setTimeout(async () => {
        const diagnostics = await lintDocument(context, event.document);
        if (diagnostics) {
          lintDiagnostics.set(event.document.uri, diagnostics);
        }
      }, 500);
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
      const uri = fileUri ?? window.activeTextEditor?.document.uri;
      if (!uri) {
        window.showErrorMessage("No BASIC file is open");
        return;
      }
      const filePath = uri.fsPath;
      const fileDir = path.dirname(filePath);
      const baseName = path.basename(filePath, path.extname(filePath));
      const outputPath = path.join(fileDir, baseName);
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

  console.log("QB64Fresh extension activated");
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
