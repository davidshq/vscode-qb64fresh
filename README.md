# QB64Fresh BASIC Extension for VSCode

Language support for QB64Fresh BASIC - a modern BASIC compiler compatible with QBasic/QuickBASIC.

## Features

### Syntax Support
- **Syntax Highlighting** - Colors for keywords, strings, numbers, comments
- **Smart Editing** - Auto-closing brackets, comment toggling, code folding

### Language Server Features
- **Real-time Diagnostics** - Errors and warnings as you type
- **Go-to-Definition** - Jump to variable, function, and SUB definitions
- **Find References** - Find all usages of a symbol
- **Hover Information** - View types and documentation on hover
- **Code Completion** - Keywords, built-in functions (240+), and user symbols
- **Signature Help** - Parameter hints for 50+ built-in functions
- **Document Symbols** (`Ctrl+Shift+O`) - Navigate to SUBs, FUNCTIONs, and TYPEs
- **Workspace Symbols** (`Ctrl+T`) - Search symbols across all open files

### Build & Run
- **Build** (`Ctrl+Shift+B`) - Compile the current BASIC file
- **Run** - Execute the compiled program
- **Build and Run** (`F5`) - Compile and execute in one action

### Code Formatting
- **Format Document** (`Shift+Alt+F`) - Format the current file using qb64fresh-fmt
- Configurable keyword case, indentation, and style presets
- Supports format on save (when enabled)

### Code Linting
- **Lint Document** - Check the current file for issues using qb64fresh-lint
- **Lint All Files** - Check all BASIC files in the workspace
- **Quick Fixes** - Click lightbulb or `Ctrl+.` for suggested fixes
- Automatic linting on save (enabled by default)
- Optional lint-as-you-type with 500ms debounce
- Configurable presets: `default`, `permissive`, `strict`, `pedantic`
- Detects unused variables, GOTO usage, deep nesting, and more

### Developer Experience
- **Startup Validation** - Warns about missing required/optional tools on activation
- **Build Error Integration** - Compiler errors appear in the Problems panel with line numbers
- **Stale Diagnostic Clearing** - Build errors auto-clear when you edit the file

## Requirements

This extension requires the following QB64Fresh binaries:
- `qb64fresh-lsp` - Language server (required for IDE features)
- `qb64fresh` - Compiler (required for Build commands)
- `qb64fresh-fmt` - Formatter (optional, for Format Document)
- `qb64fresh-lint` - Linter (optional, for code analysis)

### Building from Source

1. Clone the QB64Fresh repository:
   ```bash
   git clone https://github.com/davidshq/qb64fresh
   cd QB64Fresh
   cargo build --release
   cargo build --release -p qb64fresh-fmt
   cargo build --release -p qb64fresh-lint
   ```

2. The extension will automatically detect built binaries in `../QB64Fresh/target/release/`

### Manual Configuration

Set `qb64fresh.serverPath` in your VSCode settings to point to the language server binary.

## Extension Settings

| Setting | Description | Default |
|---------|-------------|---------|
| `qb64fresh.serverPath` | Path to the qb64fresh-lsp binary | Auto-detect |
| `qb64fresh.compilerPath` | Path to the qb64fresh compiler binary | Auto-detect |
| `qb64fresh.formatterPath` | Path to the qb64fresh-fmt formatter binary | Auto-detect |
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
| `F5` | Build and Run |
| `Ctrl+Shift+B` | Build |
| `Shift+Alt+F` | Format Document |
| `F12` | Go to Definition |
| `Shift+F12` | Find All References |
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

- [QB64Fresh Compiler](../QB64Fresh/) - The modern QB64 compiler
- [QB64 Phoenix Edition](https://qb64phoenix.com/) - The original QB64 project

## License

MIT

---

*Works with QB64Fresh compiler (99.1% QB4.5 compatible)*
