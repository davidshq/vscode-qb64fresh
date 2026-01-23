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
} from "vscode";
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  TransportKind,
} from "vscode-languageclient/node";

let client: LanguageClient | undefined;
let outputTerminal: Terminal | undefined;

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
 * Builds the current BASIC file.
 *
 * @param context - Extension context
 * @param fileUri - Optional URI of file to build (uses active editor if not provided)
 * @returns Promise resolving to the output executable path, or undefined on failure
 */
async function buildFile(
  context: ExtensionContext,
  fileUri?: Uri
): Promise<string | undefined> {
  // Get the file to build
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

  // Find compiler
  const compilerPath = findCompilerPath(context);
  if (!compilerPath) {
    window.showErrorMessage(
      "Could not find qb64fresh compiler. Please build it with `cargo build` in the QB64Fresh directory."
    );
    return undefined;
  }

  // Show progress
  return window.withProgress(
    {
      location: { viewId: "explorer" },
      title: "Building...",
    },
    async () => {
      const terminal = getTerminal();
      terminal.show();

      // Build command: qb64fresh input.bas -o output
      terminal.sendText(`"${compilerPath}" "${filePath}" -o "${outputPath}"`);

      // We can't easily detect when the build finishes in a terminal,
      // so we return the expected output path and let the user see results
      return outputPath;
    }
  );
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

  // Register build command
  const buildCommand = commands.registerCommand(
    "qb64fresh.build",
    async (fileUri?: Uri) => {
      await buildFile(context, fileUri);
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
      const outputPath = await buildFile(context, fileUri);
      if (outputPath) {
        // Add a small delay to let the build complete
        // In a real implementation, we'd wait for build success
        setTimeout(() => {
          runExecutable(outputPath);
        }, 1000);
      }
    }
  );
  context.subscriptions.push(buildAndRunCommand);

  console.log("QB64Fresh extension activated");
}

export function deactivate(): Thenable<void> | undefined {
  if (!client) {
    return undefined;
  }
  return client.stop();
}
