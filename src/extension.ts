/**
 * QB64Fresh VSCode Extension
 *
 * This extension connects to the qb64fresh-lsp language server to provide
 * IDE features for BASIC files: diagnostics, hover information, and more.
 */

import * as path from "path";
import * as fs from "fs";
import { workspace, ExtensionContext, window } from "vscode";
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  TransportKind,
} from "vscode-languageclient/node";

let client: LanguageClient | undefined;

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

  console.log("QB64Fresh extension activated");
}

export function deactivate(): Thenable<void> | undefined {
  if (!client) {
    return undefined;
  }
  return client.stop();
}
