/**
 * Pure utility functions extracted for testability.
 *
 * These functions contain the core logic without VS Code API dependencies,
 * making them easy to unit test.
 */

/**
 * Severity levels matching VS Code's DiagnosticSeverity enum values.
 * 0 = Error, 1 = Warning, 2 = Information, 3 = Hint
 */
export enum Severity {
  Error = 0,
  Warning = 1,
  Information = 2,
  Hint = 3,
}

/**
 * Parsed error information from compiler output.
 */
export interface ParsedError {
  /** 0-based line number */
  line: number;
  /** Error message */
  message: string;
}

/**
 * Convert a severity string to a Severity enum value.
 *
 * @param severity - Severity string from linter output ("error", "warning", "hint", etc.)
 * @returns Corresponding Severity enum value
 *
 * @example
 * ```ts
 * convertSeverity("error") // returns Severity.Error (0)
 * convertSeverity("WARNING") // returns Severity.Warning (1) - case insensitive
 * convertSeverity("unknown") // returns Severity.Information (2) - default
 * ```
 */
export function convertSeverity(severity: string): Severity {
  switch (severity.toLowerCase()) {
    case "error":
      return Severity.Error;
    case "warning":
      return Severity.Warning;
    case "hint":
      return Severity.Hint;
    default:
      return Severity.Information;
  }
}

/**
 * Parse compiler output for error lines.
 *
 * Extracts line numbers and messages from compiler output in the format:
 * ```
 * Parse errors:
 *   line 5: Unexpected token
 *   line 10: Missing END IF
 * ```
 *
 * @param output - Raw compiler output string
 * @returns Array of parsed errors with 0-based line numbers
 *
 * @example
 * ```ts
 * const output = "Parse errors:\n  line 5: Unexpected token";
 * const errors = parseCompilerOutput(output);
 * // returns [{ line: 4, message: "Unexpected token" }]
 * ```
 */
export function parseCompilerOutput(output: string): ParsedError[] {
  const errors: ParsedError[] = [];

  // Match error lines: "  line N: message"
  const errorRegex = /^\s*line\s+(\d+):\s*(.+)$/gm;
  let match;

  while ((match = errorRegex.exec(output)) !== null) {
    const lineNum = parseInt(match[1], 10) - 1; // Convert to 0-based
    const message = match[2];

    errors.push({
      line: Math.max(0, lineNum), // Ensure non-negative
      message,
    });
  }

  return errors;
}

/**
 * Clamp a line number to a valid range.
 *
 * @param line - 0-based line number
 * @param maxLine - Maximum valid line number (0-based, typically lineCount - 1)
 * @returns Clamped line number in range [0, maxLine]
 */
export function clampLine(line: number, maxLine: number): number {
  return Math.max(0, Math.min(line, maxLine));
}

/**
 * Extract JSON array from a string that may contain other text.
 *
 * Useful for parsing linter output that may include non-JSON text
 * before or after the actual JSON data.
 *
 * @param text - Text that may contain a JSON array
 * @returns The extracted JSON array string, or null if not found
 *
 * @example
 * ```ts
 * extractJsonArray('Some text [{"a":1}] more text') // returns '[{"a":1}]'
 * extractJsonArray('no json here') // returns null
 * ```
 */
export function extractJsonArray(text: string): string | null {
  const match = text.match(/\[[\s\S]*\]/);
  return match ? match[0] : null;
}

/**
 * Parse a JSON array of linter diagnostics.
 *
 * @param json - JSON string representing an array of diagnostics
 * @returns Parsed array, or empty array if parsing fails
 */
export function parseLinterJson<T>(json: string): T[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
