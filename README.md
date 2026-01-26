# QB64Fresh BASIC Extension for VSCode

Language support for QB64Fresh BASIC - a modern BASIC compiler compatible with QBasic/QuickBASIC.

## Features

### Syntax Support
- **Syntax Highlighting** - Colors for keywords, strings, numbers, comments
- **Smart Editing** - Auto-closing brackets, comment toggling, code folding

### Language Server Features
- **Real-time Diagnostics** - Errors and warnings as you type
- **Go-to-Definition** (`F12`) - Jump to variable, function, and SUB definitions
- **Find References** (`Shift+F12`) - Find all usages of a symbol
- **Rename Symbol** (`F2`) - Rename variables, functions, and SUBs across files
- **Hover Information** - View types and documentation on hover
- **Code Completion** (`Ctrl+Space`) - Keywords, built-in functions (240+), and user symbols
- **Signature Help** (`Ctrl+Shift+Space`) - Parameter hints for 50+ built-in functions
- **Inlay Hints** - Type annotations shown inline for variables
- **Document Symbols** (`Ctrl+Shift+O`) - Navigate to SUBs, FUNCTIONs, and TYPEs
- **Workspace Symbols** (`Ctrl+T`) - Search symbols across all open files

### Build & Run
- **Build** (`Ctrl+Shift+B`) - Compile the current BASIC file
- **Run** - Execute the compiled program
- **Build and Run** (`F5`) - Compile and execute in one action
- **Task Integration** - Build tasks appear in `Terminal > Run Task...`

### Code Formatting
- **Format Document** (`Shift+Alt+F`) - Format the current file using qb64fresh-fmt
- **Format Selection** (`Ctrl+K Ctrl+F`) - Format only the selected code
- Configurable keyword case, indentation, and style presets
- Supports format on save (when enabled)

### Code Linting
- **Lint Document** - Check the current file for issues using qb64fresh-lint
- **Lint All Files** - Check all BASIC files in the workspace
- **Quick Fixes** - Click lightbulb or `Ctrl+.` for suggested fixes
- Automatic linting on save (enabled by default)
- Optional lint-as-you-type with 500ms debounce
- Configurable presets: `default`, `permissive`, `strict`, `pedantic`

### Debugging
- **Full DAP Support** - Debug Adapter Protocol integration via qb64fresh-debug
- **Set Breakpoints** (`F9`) - Click in the gutter or press `F9` to toggle breakpoints
- **Step Through Code** - Step over (`F10`), step into (`F11`), step out (`Shift+F11`)
- **Variable Inspection** - View variables in the Debug panel (runtime integration in progress)
- **Watch Expressions** (`F4`) - Monitor variable values during debugging (runtime integration in progress)
- **Call Stack** (`F12` when paused) - Navigate the call stack when paused
- **Launch Configurations** - Configure program arguments, working directory, and break options
- Auto-configuration when a BASIC file is open
- **Note:** Debugger infrastructure is complete; runtime–debugger IPC integration is in progress

### Developer Experience
- **Status Bar** - Shows tool availability (LSP, Build, Fmt, Lint)
- **Startup Validation** - Warns about missing required/optional tools on activation
- **Build Error Integration** - Compiler errors appear in the Problems panel with line numbers
- **Stale Diagnostic Clearing** - Build errors auto-clear when you edit the file
- **Workspace Trust** - Build/Run disabled in untrusted workspaces for security

## Requirements

This extension requires the following QB64Fresh binaries:
- `qb64fresh-lsp` - Language server (required for IDE features)
- `qb64fresh` - Compiler (required for Build commands)
- `qb64fresh-fmt` - Formatter (optional, for Format Document)
- `qb64fresh-lint` - Linter (optional, for code analysis)
- `qb64fresh-debug` - Debugger (optional, for debugging support)

### Installation from Marketplace

Install the extension from the VSCode Marketplace, then configure the tool paths in settings.

### Building from Source

1. Clone the QB64Fresh repository:
   ```bash
   git clone https://github.com/davidshq/qb64fresh
   cd qb64fresh
   cargo build --release
   cargo build --release -p qb64fresh-fmt
   cargo build --release -p qb64fresh-lint
   cargo build --release -p qb64fresh-debug
   ```

2. Configure the paths in VSCode settings, or add the binaries to your system PATH.

### Auto-Detection

The extension searches for binaries in this order:
1. User-configured paths in settings
2. System PATH
3. (For development) Sibling `QB64Fresh/target/` directory

### Manual Configuration

Set paths explicitly in your VSCode settings:
```json
{
  "qb64fresh.serverPath": "/path/to/qb64fresh-lsp",
  "qb64fresh.compilerPath": "/path/to/qb64fresh",
  "qb64fresh.formatterPath": "/path/to/qb64fresh-fmt",
  "qb64fresh.linterPath": "/path/to/qb64fresh-lint",
  "qb64fresh.debuggerPath": "/path/to/qb64fresh-debug"
}
```

## Extension Settings

| Setting | Description | Default |
|---------|-------------|---------|
| `qb64fresh.serverPath` | Path to the qb64fresh-lsp binary | Auto-detect |
| `qb64fresh.compilerPath` | Path to the qb64fresh compiler binary | Auto-detect |
| `qb64fresh.formatterPath` | Path to the qb64fresh-fmt formatter binary | Auto-detect |
| `qb64fresh.debuggerPath` | Path to the qb64fresh-debug debugger binary | Auto-detect |
| `qb64fresh.formatOnSave` | Automatically format BASIC files on save | `false` |
| `qb64fresh.formatter.style` | Formatting style preset (`default`, `minimal`, `qb64`, `pretty`) | `default` |
| `qb64fresh.formatter.keywordCase` | Keyword capitalization (`upper`, `lower`, `title`, `preserve`) | `upper` |
| `qb64fresh.formatter.indentWidth` | Spaces per indent level (1-8) | `4` |
| `qb64fresh.linterPath` | Path to the qb64fresh-lint binary | Auto-detect |
| `qb64fresh.linter.enabled` | Enable linting | `true` |
| `qb64fresh.linter.lintOnSave` | Lint files when saved | `true` |
| `qb64fresh.linter.lintOnType` | Lint as you type (500ms debounce) | `false` |
| `qb64fresh.linter.preset` | Lint rule preset (`default`, `permissive`, `strict`, `pedantic`) | `default` |
| `qb64fresh.linter.enableRules` | Additional rules to enable | `[]` |
| `qb64fresh.linter.disableRules` | Rules to disable | `[]` |
| `qb64fresh.trace.server` | Traces communication between VSCode and the language server | `off` |

## Lint Rules

The linter supports multiple presets with different rule sets:

| Preset | Description |
|--------|-------------|
| `default` | Correctness rules only - catches real bugs |
| `permissive` | Relaxed rules for legacy code |
| `strict` | Default + style rules |
| `pedantic` | All rules enabled |

### Available Rules

| Rule | Severity | Description |
|------|----------|-------------|
| `unused_variable` | Warning | Variable declared but never used |
| `implicit_variable` | Warning | Variable used without declaration (when OPTION _EXPLICIT expected) |
| `goto_usage` | Info | GOTO statement detected (consider structured control flow) |
| `gosub_usage` | Info | GOSUB statement detected (consider using SUB/FUNCTION) |
| `deep_nesting` | Warning | Code nested more than 4 levels deep |
| `long_line` | Info | Line exceeds 120 characters |
| `missing_end` | Error | Block statement missing END |

### Configuring Rules

Enable or disable specific rules in settings:
```json
{
  "qb64fresh.linter.preset": "strict",
  "qb64fresh.linter.enableRules": ["long_line"],
  "qb64fresh.linter.disableRules": ["goto_usage"]
}
```

## Development

### Building the Extension

```bash
npm install
npm run compile
```

### Testing

Press `F5` in VSCode to launch the Extension Development Host.

### Packaging

```bash
npm run package
```

This creates a `.vsix` file that can be installed in VSCode.

## Supported File Types

| Extension | Description |
|-----------|-------------|
| `.bas` | BASIC source files |
| `.bi` | BASIC include files (declarations) |
| `.bm` | BASIC module files (implementations) |

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `F2` | Rename Symbol |
| `F4` | Watch List (when debugging) |
| `F5` | Build and Run / Start Debugging |
| `F9` | Toggle Breakpoint |
| `F10` | Step Over (when debugging) |
| `F11` | Step Into (when debugging) |
| `Shift+F11` | Step Out (when debugging) |
| `F12` | Go to Definition |
| `Shift+F12` | Find All References |
| `Ctrl+Shift+B` | Build |
| `Shift+Alt+F` | Format Document |
| `Ctrl+Space` | Trigger Completion |
| `Ctrl+Shift+Space` | Trigger Signature Help |
| `Ctrl+/` | Toggle Line Comment |

## Troubleshooting

### Extension not activating
- Ensure a `.bas` file is open
- Check that `qb64fresh-lsp` is built and accessible

### No diagnostics showing
- Enable tracing: Set `qb64fresh.trace.server` to `verbose`
- Check the Output panel for "QB64Fresh Language Server"

### Language server not found
- Set `qb64fresh.serverPath` explicitly in settings
- Verify the binary exists and is executable

## Related Projects

- [QB64Fresh Compiler](https://github.com/davidshq/qb64fresh) - The modern QB64 compiler
- [QB64 Phoenix Edition](https://qb64phoenix.com/) - The original QB64 project

## Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Development Setup

```bash
git clone https://github.com/davidshq/vscode-qb64fresh
cd vscode-qb64fresh
npm install
npm run compile
```

Press `F5` in VSCode to launch the Extension Development Host for testing.

## License

MIT

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for version history.

---

*Works with QB64Fresh compiler (99.1% QB4.5 compatible, 114/115 test files passing)*
