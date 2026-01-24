import * as assert from "assert";
import {
  Severity,
  convertSeverity,
  parseCompilerOutput,
  clampLine,
  extractJsonArray,
  parseLinterJson,
} from "../../utils";

suite("Utils Test Suite", () => {
  suite("convertSeverity", () => {
    test("converts 'error' to Severity.Error", () => {
      assert.strictEqual(convertSeverity("error"), Severity.Error);
    });

    test("converts 'warning' to Severity.Warning", () => {
      assert.strictEqual(convertSeverity("warning"), Severity.Warning);
    });

    test("converts 'hint' to Severity.Hint", () => {
      assert.strictEqual(convertSeverity("hint"), Severity.Hint);
    });

    test("converts unknown values to Severity.Information", () => {
      assert.strictEqual(convertSeverity("info"), Severity.Information);
      assert.strictEqual(convertSeverity("notice"), Severity.Information);
      assert.strictEqual(convertSeverity(""), Severity.Information);
    });

    test("is case insensitive", () => {
      assert.strictEqual(convertSeverity("ERROR"), Severity.Error);
      assert.strictEqual(convertSeverity("Error"), Severity.Error);
      assert.strictEqual(convertSeverity("WARNING"), Severity.Warning);
      assert.strictEqual(convertSeverity("HINT"), Severity.Hint);
    });
  });

  suite("parseCompilerOutput", () => {
    test("parses single error line", () => {
      const output = "Parse errors:\n  line 5: Unexpected token";
      const errors = parseCompilerOutput(output);

      assert.strictEqual(errors.length, 1);
      assert.strictEqual(errors[0].line, 4); // 0-based
      assert.strictEqual(errors[0].message, "Unexpected token");
    });

    test("parses multiple error lines", () => {
      const output = `Semantic errors:
  line 10: Variable 'x' not declared
  line 15: Type mismatch
  line 20: Missing END IF`;
      const errors = parseCompilerOutput(output);

      assert.strictEqual(errors.length, 3);
      assert.strictEqual(errors[0].line, 9);
      assert.strictEqual(errors[0].message, "Variable 'x' not declared");
      assert.strictEqual(errors[1].line, 14);
      assert.strictEqual(errors[1].message, "Type mismatch");
      assert.strictEqual(errors[2].line, 19);
      assert.strictEqual(errors[2].message, "Missing END IF");
    });

    test("handles line 1 (converts to 0-based)", () => {
      const output = "  line 1: Error on first line";
      const errors = parseCompilerOutput(output);

      assert.strictEqual(errors.length, 1);
      assert.strictEqual(errors[0].line, 0);
    });

    test("returns empty array for no errors", () => {
      const output = "Compilation successful!";
      const errors = parseCompilerOutput(output);

      assert.strictEqual(errors.length, 0);
    });

    test("handles empty output", () => {
      const errors = parseCompilerOutput("");
      assert.strictEqual(errors.length, 0);
    });

    test("handles mixed content with errors", () => {
      const output = `Starting compilation...
Parse errors:
  line 7: Syntax error
Building...
  line 12: Another error
Done.`;
      const errors = parseCompilerOutput(output);

      assert.strictEqual(errors.length, 2);
      assert.strictEqual(errors[0].line, 6);
      assert.strictEqual(errors[1].line, 11);
    });

    test("preserves full error message with colons", () => {
      const output = "  line 5: Expected: END IF";
      const errors = parseCompilerOutput(output);

      assert.strictEqual(errors[0].message, "Expected: END IF");
    });
  });

  suite("clampLine", () => {
    test("returns line when within range", () => {
      assert.strictEqual(clampLine(5, 10), 5);
    });

    test("clamps negative line to 0", () => {
      assert.strictEqual(clampLine(-1, 10), 0);
      assert.strictEqual(clampLine(-100, 10), 0);
    });

    test("clamps line above max to max", () => {
      assert.strictEqual(clampLine(15, 10), 10);
      assert.strictEqual(clampLine(100, 10), 10);
    });

    test("handles edge cases", () => {
      assert.strictEqual(clampLine(0, 0), 0);
      assert.strictEqual(clampLine(0, 10), 0);
      assert.strictEqual(clampLine(10, 10), 10);
    });
  });

  suite("extractJsonArray", () => {
    test("extracts JSON array from text", () => {
      const text = 'Some text [{"a":1}] more text';
      assert.strictEqual(extractJsonArray(text), '[{"a":1}]');
    });

    test("extracts multiline JSON array", () => {
      const text = `Output:
[
  {"line": 1},
  {"line": 2}
]
Done.`;
      const result = extractJsonArray(text);
      assert.ok(result);
      assert.ok(result.includes('"line": 1'));
    });

    test("returns null when no array found", () => {
      assert.strictEqual(extractJsonArray("no json here"), null);
      assert.strictEqual(extractJsonArray(""), null);
    });

    test("extracts first array when multiple present", () => {
      const text = "[1] and [2]";
      // The regex is greedy, so it matches from first [ to last ]
      assert.strictEqual(extractJsonArray(text), "[1] and [2]");
    });

    test("handles empty array", () => {
      assert.strictEqual(extractJsonArray("result: []"), "[]");
    });
  });

  suite("parseLinterJson", () => {
    test("parses valid JSON array", () => {
      const json = '[{"severity":"error","message":"test"}]';
      const result = parseLinterJson<{ severity: string; message: string }>(json);

      assert.strictEqual(result.length, 1);
      assert.strictEqual(result[0].severity, "error");
      assert.strictEqual(result[0].message, "test");
    });

    test("returns empty array for invalid JSON", () => {
      const result = parseLinterJson("not json");
      assert.strictEqual(result.length, 0);
    });

    test("returns empty array for non-array JSON", () => {
      const result = parseLinterJson('{"key": "value"}');
      assert.strictEqual(result.length, 0);
    });

    test("handles empty array", () => {
      const result = parseLinterJson("[]");
      assert.strictEqual(result.length, 0);
    });
  });
});
