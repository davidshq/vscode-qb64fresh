# QB64Fresh BASIC Extension for VSCode

Language support for QB64Fresh BASIC - a modern BASIC compiler compatible with QBasic/QuickBASIC.

## Features

- **Syntax Highlighting** - Colors for keywords, strings, numbers, comments
- **Real-time Diagnostics** - Errors and warnings as you type
- **Hover Information** - Token information on hover
- **Smart Editing** - Auto-closing brackets, comment toggling, code folding

## Requirements

This extension requires the `qb64fresh-lsp` language server binary.

### Building from Source

1. Clone the QB64Fresh repository:
   ```bash
   git clone https://github.com/TODO/qb64fresh
   cd QB64Fresh
   cargo build
   ```

2. The extension will automatically detect the built binary in `../QB64Fresh/target/debug/qb64fresh-lsp`

### Manual Configuration

Set `qb64fresh.serverPath` in your VSCode settings to point to the language server binary.

## Extension Settings

- `qb64fresh.serverPath` - Path to the qb64fresh-lsp binary (leave empty for auto-detection)
- `qb64fresh.trace.server` - Traces communication between VSCode and the language server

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

- `.bas` - BASIC source files
- `.bi` - BASIC include files (declarations)
- `.bm` - BASIC module files (implementations)

## License

MIT
