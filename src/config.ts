/**
 * Configuration and path utilities for QB64Fresh extension.
 *
 * This module handles:
 * - Finding QB64Fresh tool binaries (compiler, LSP, formatter, linter)
 * - Reading configuration from VS Code settings
 * - Building command-line arguments for tools
 * - Validating tool availability
 */

import * as path from "path";
import * as fs from "fs";
import { workspace, ExtensionContext } from "vscode";

// ============================================================================
// Constants
// ============================================================================

/** Maximum buffer size for tool output (10 MB) */
export const MAX_BUFFER_SIZE = 10 * 1024 * 1024;

/** Sibling project directory name for development builds */
export const SIBLING_PROJECT_DIR = "QB64Fresh";

/** Binary names for QB64Fresh tools */
export const BINARIES = {
  LSP: "qb64fresh-lsp",
  COMPILER: "qb64fresh",
  FORMATTER: "qb64fresh-fmt",
  LINTER: "qb64fresh-lint",
  DEBUGGER: "qb64fresh-debug",
} as const;

// ============================================================================
// Logger Interface
// ============================================================================

/**
 * Logger interface for dependency injection.
 * Allows the config module to report warnings without depending on extension globals.
 */
export interface Logger {
  log(message: string): void;
  warn(message: string): void;
}

/** No-op logger for when logging is not needed */
export const nullLogger: Logger = {
  log: () => {},
  warn: () => {},
};

// ============================================================================
// Platform Utilities
// ============================================================================

/**
 * Gets the platform-specific binary name (adds .exe on Windows).
 */
export function getBinaryName(baseName: string): string {
  return process.platform === "win32" ? `${baseName}.exe` : baseName;
}

/**
 * Checks if a binary file exists, accounting for Windows .exe extension.
 */
export function binaryFileExists(binaryPath: string): boolean {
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
 * Check if a binary exists in the system PATH.
 */
export function binaryExistsInPath(binaryPath: string): boolean {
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

// ============================================================================
// Binary Path Finding
// ============================================================================

/**
 * Options for finding a binary path.
 */
export interface FindBinaryOptions {
  /** Extension context for finding extension path */
  context: ExtensionContext;
  /** Name of the binary (e.g., "qb64fresh-lsp") */
  binaryName: string;
  /** Settings key for user-configured path (e.g., "serverPath") */
  configKey: string;
  /** Human-readable name for warning messages */
  displayName: string;
  /** Optional logger for warnings */
  logger?: Logger;
}

/**
 * Finds a QB64Fresh binary by name.
 *
 * Search order:
 * 1. User-configured path in settings
 * 2. Sibling QB64Fresh project debug build
 * 3. Sibling QB64Fresh project release build
 * 4. System PATH (returns the name, lets OS find it)
 */
export function findBinaryPath(options: FindBinaryOptions): string | undefined {
  const { context, binaryName, configKey, displayName, logger = nullLogger } = options;

  // 1. Check user configuration
  const config = workspace.getConfiguration("qb64fresh");
  const configuredPath = config.get<string>(configKey);
  if (configuredPath && configuredPath.trim() !== "") {
    if (binaryFileExists(configuredPath)) {
      return configuredPath;
    }
    logger.warn(`Configured ${displayName} path not found: ${configuredPath}`);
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

// ============================================================================
// Convenience Functions for Specific Binaries
// ============================================================================

/**
 * Finds the qb64fresh-lsp language server binary.
 */
export function findServerPath(context: ExtensionContext, logger?: Logger): string | undefined {
  return findBinaryPath({
    context,
    binaryName: BINARIES.LSP,
    configKey: "serverPath",
    displayName: "qb64fresh-lsp",
    logger,
  });
}

/**
 * Finds the qb64fresh compiler binary.
 */
export function findCompilerPath(context: ExtensionContext, logger?: Logger): string | undefined {
  return findBinaryPath({
    context,
    binaryName: BINARIES.COMPILER,
    configKey: "compilerPath",
    displayName: "qb64fresh compiler",
    logger,
  });
}

/**
 * Finds the qb64fresh-fmt formatter binary.
 */
export function findFormatterPath(context: ExtensionContext, logger?: Logger): string | undefined {
  return findBinaryPath({
    context,
    binaryName: BINARIES.FORMATTER,
    configKey: "formatterPath",
    displayName: "qb64fresh-fmt",
    logger,
  });
}

/**
 * Finds the qb64fresh-lint linter binary.
 */
export function findLinterPath(context: ExtensionContext, logger?: Logger): string | undefined {
  return findBinaryPath({
    context,
    binaryName: BINARIES.LINTER,
    configKey: "linterPath",
    displayName: "qb64fresh-lint",
    logger,
  });
}

/**
 * Finds the qb64fresh-debug debugger binary.
 */
export function findDebuggerPath(context: ExtensionContext, logger?: Logger): string | undefined {
  return findBinaryPath({
    context,
    binaryName: BINARIES.DEBUGGER,
    configKey: "debuggerPath",
    displayName: "qb64fresh-debug",
    logger,
  });
}

// ============================================================================
// Tool Argument Building
// ============================================================================

/**
 * Build command-line arguments for the formatter based on settings.
 */
export function getFormatterArgs(): string[] {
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
 * Build command-line arguments for the linter based on settings.
 */
export function getLinterArgs(filePath: string): string[] {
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

// ============================================================================
// Tool Validation
// ============================================================================

/**
 * Result of tool validation.
 */
export interface ToolValidationResult {
  /** Tools that are required but missing */
  missingRequired: string[];
  /** Tools that are optional but missing */
  missingOptional: string[];
  /** All tools are available */
  allAvailable: boolean;
}

/**
 * Validate tool paths and return information about what's available.
 */
export function validateToolPaths(context: ExtensionContext): ToolValidationResult {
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

  // Check debugger (optional)
  const debuggerPath = findDebuggerPath(context);
  if (!debuggerPath || !binaryExistsInPath(debuggerPath)) {
    missingOptional.push("qb64fresh-debug (debugger)");
  }

  return {
    missingRequired,
    missingOptional,
    allAvailable: missingRequired.length === 0 && missingOptional.length === 0,
  };
}

/**
 * Get a summary of available tools for status display.
 */
export function getToolStatus(context: ExtensionContext): {
  lsp: boolean;
  compiler: boolean;
  formatter: boolean;
  linter: boolean;
  debugger: boolean;
} {
  const lspPath = findServerPath(context);
  const compilerPath = findCompilerPath(context);
  const formatterPath = findFormatterPath(context);
  const linterPath = findLinterPath(context);
  const debuggerPath = findDebuggerPath(context);

  return {
    lsp: !!lspPath && binaryExistsInPath(lspPath),
    compiler: !!compilerPath && binaryExistsInPath(compilerPath),
    formatter: !!formatterPath && binaryExistsInPath(formatterPath),
    linter: !!linterPath && binaryExistsInPath(linterPath),
    debugger: !!debuggerPath && binaryExistsInPath(debuggerPath),
  };
}
