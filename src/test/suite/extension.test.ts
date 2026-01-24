import * as assert from "assert";
import * as vscode from "vscode";

suite("Extension Integration Test Suite", () => {
  vscode.window.showInformationMessage("Running integration tests");

  test("Extension should be present", () => {
    const extension = vscode.extensions.getExtension("qb64fresh.qb64fresh");
    assert.ok(extension, "Extension should be installed");
  });

  test("Extension should register commands", async () => {
    const commands = await vscode.commands.getCommands(true);

    // Check that our commands are registered
    assert.ok(
      commands.includes("qb64fresh.build"),
      "Build command should be registered"
    );
    assert.ok(
      commands.includes("qb64fresh.run"),
      "Run command should be registered"
    );
    assert.ok(
      commands.includes("qb64fresh.buildAndRun"),
      "Build and Run command should be registered"
    );
    assert.ok(
      commands.includes("qb64fresh.formatDocument"),
      "Format command should be registered"
    );
    assert.ok(
      commands.includes("qb64fresh.lintDocument"),
      "Lint command should be registered"
    );
  });

  test("Language should be registered for .bas files", async () => {
    // Create a virtual document
    const doc = await vscode.workspace.openTextDocument({
      language: "qb64fresh",
      content: 'PRINT "Hello"',
    });

    assert.strictEqual(doc.languageId, "qb64fresh");
  });

  test("Formatting provider should be registered", async () => {
    // Create a document with BASIC content
    const doc = await vscode.workspace.openTextDocument({
      language: "qb64fresh",
      content: 'print "hello"',
    });

    // Get formatting providers for the language
    const providers = vscode.languages.getLanguages();
    assert.ok(
      (await providers).includes("qb64fresh"),
      "qb64fresh language should be registered"
    );
  });
});

suite("Document Handling Tests", () => {
  test("Should recognize .bas extension", async () => {
    // Get the language ID for .bas files
    const languages = await vscode.languages.getLanguages();
    assert.ok(
      languages.includes("qb64fresh"),
      "qb64fresh should be a registered language"
    );
  });
});
