/**
 * Simple unit test runner for pure utility functions.
 * Does not require VS Code to run.
 *
 * Only runs *.unit.test.js files - integration tests (*.test.js) require VS Code.
 */
import Mocha from "mocha";
import * as path from "path";
import { glob } from "glob";

async function run() {
  const mocha = new Mocha({
    ui: "tdd",
    color: true,
    timeout: 5000,
  });

  const testsRoot = path.resolve(__dirname, "./suite");

  // Only find unit test files (not integration tests that need VS Code)
  const files = await glob("**/*.unit.test.js", { cwd: testsRoot });

  if (files.length === 0) {
    console.log("No unit tests found. Looking for *.unit.test.ts files.");
    process.exit(0);
  }

  // Add files to the test suite
  files.forEach((f) => mocha.addFile(path.resolve(testsRoot, f)));

  // Run the tests
  mocha.run((failures) => {
    process.exit(failures > 0 ? 1 : 0);
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
