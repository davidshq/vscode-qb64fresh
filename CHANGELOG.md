# Changelog

All notable changes to the QB64Fresh VSCode Extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-01-26

### Added

#### Core Features
- Language Server Protocol (LSP) integration with qb64fresh-lsp
- Syntax highlighting for QB64Fresh BASIC (.bas, .bi, .bm files)
- Build and Run commands with F5 and Ctrl+Shift+B keybindings
- Code completion for keywords and 240+ built-in functions
- Go-to-definition and find references
- Hover information for symbols
- Document and workspace symbol navigation

#### Formatting
- Document formatting via qb64fresh-fmt
- Range/selection formatting support
- Format on save option
- Configurable keyword case, indent width, and style presets

#### Linting
- Real-time linting via qb64fresh-lint
- Lint on save and lint on type options
- Quick fixes for common issues
- Multiple presets: default, permissive, strict, pedantic
- Configurable rule enable/disable

#### Developer Experience
- Status bar showing tool availability
- Build errors integrated into Problems panel
- Task Provider for Terminal > Run Task integration
- Problem matcher for compiler output
- Workspace Trust support for security
- Output channel for debugging

#### Snippets
- 50+ code snippets for common patterns
- Control structures (IF, FOR, WHILE, SELECT CASE)
- Graphics commands (SCREEN, LINE, CIRCLE, PAINT)
- File I/O patterns
- Data structures (TYPE, arrays)

### Fixed
- Snippet placeholder collision in PAINT snippet
- String escape pattern now uses BASIC doubled quotes (`""`)
- REM comments now work after colons (`: REM comment`)
- TYPE...END TYPE blocks now fold correctly
- Race condition in lint-on-type when document closes
- Windows binary paths now handle .exe extension correctly

### Security
- Build and Run commands disabled in untrusted workspaces
- Extension declares limited untrusted workspace support

## [Unreleased]

### Added
- **Rename Symbol** (`F2`): Rename variables, functions, and SUBs across files
- **Inlay Hints**: Type annotations shown inline for variables
- **Signature Help** (`Ctrl+Shift+Space`): Parameter hints for 50+ built-in functions
- **Debugger integration**: Full DAP (Debug Adapter Protocol) support via qb64fresh-debug
  - Set breakpoints (`F9`), step through code (`F10`, `F11`, `Shift+F11`)
  - Launch configurations with support for program arguments, working directory, and break options
  - Auto-detection of debugger binary path
  - Debug configuration provider for easy setup
  - **Note:** Debugger infrastructure complete; runtime–debugger IPC integration in progress

### Changed
- Updated documentation to reflect all implemented LSP features
- Clarified debugger status (infrastructure complete, runtime integration in progress)

### Planned
- More quick fixes for lint rules
- Workspace-wide build support
- Enhanced watch expression evaluation (requires runtime integration)

---

For more details, see the [README](README.md).
