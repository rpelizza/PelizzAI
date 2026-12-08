# Shell and portability

Read when the task runs shell commands on Windows/PowerShell or writes commands for them.

- Shell blocks in the skills are examples for POSIX/bash; they are not a license to run them blindly on Windows.
- On Windows/PowerShell, use the appropriate equivalent or run through Bash when available, such as Git Bash or WSL.
- The `git`, `gh`, `glab`, `npm`, and `pnpm` commands are usually equivalent across environments. Detect the package manager by lockfile and the commands by real manifests/scripts.
- Prefer the agent's native file read and write tools when they are safer, more portable, and better suited than shell commands.

| POSIX / Bash              | PowerShell                                                  |
| ------------------------- | ----------------------------------------------------------- |
| `ls foo 2>/dev/null`      | `Get-ChildItem foo -ErrorAction SilentlyContinue`           |
| `cmd 2>/dev/null`         | `cmd 2>$null`                                               |
| `$VAR` / `export VAR=x`   | `$env:VAR` / `$env:VAR = 'x'`                               |
| `if [ -f f ]; then`       | `if (Test-Path f) {`                                        |
| `grep -oE pat \| head -1` | `Select-String pat \| Select-Object -First 1`               |
| `find . -name '*.x'`      | `Get-ChildItem -Recurse -Filter *.x`                        |
| `cmd1 && cmd2`            | `cmd1 && cmd2` in PowerShell 7+ or `cmd1; if ($?) { cmd2 }` |
| here-doc `<<'EOF'`        | here-string `@'...'@`                                       |
| `rm -rf dir`              | `Remove-Item dir -Recurse -Force`                           |
