---
name: code-timeline-recovery
description: Recover a file from Code-family local History (Timeline) after a git reset, delete, or overwrite. Works on VS Code, Cursor / Grok Build, and VS Code Server. Read History first; restore only when asked.
---

# Code Timeline recovery

VS Code, Cursor / Grok Build, and VS Code Server keep a local file History, independent of git. Each save writes a snapshot. Those snapshots survive `git reset --hard`, deletion, and overwrite on the same machine.

Use this before reverse-engineering compiled output.

```
scripts/code-timeline-recovery.mjs roots
scripts/code-timeline-recovery.mjs find --path fragment [--app code|cursor|insiders|codium|server]
scripts/code-timeline-recovery.mjs list --path file
scripts/code-timeline-recovery.mjs show --path file [--index -1]
scripts/code-timeline-recovery.mjs restore --path file --out dest [--index -1]
scripts/code-timeline-recovery.mjs drill
```

Node >= 22, no dependencies. `--index -1` is the latest snapshot. `restore` writes `--out`; it does not overwrite the original unless `--out` is that path.

## Where History lives

| App | Windows | Linux / macOS |
|---|---|---|
| VS Code | `%APPDATA%\Code\User\History` | `~/.config/Code/User/History` |
| Insiders | `%APPDATA%\Code - Insiders\User\History` | `~/.config/Code - Insiders/User/History` |
| Cursor / Grok Build | `%APPDATA%\Cursor\User\History` | `~/.config/Cursor/User/History` |
| VSCodium | `%APPDATA%\VSCodium\User\History` | `~/.config/VSCodium/User/History` |
| VS Code Server | `~/.vscode-server/data/User/History` | same |

Each file has a random folder with `entries.json` and snapshot files named by `entries[].id`. `resource` is a `file://` or `vscode-remote://` URI. Match on the decoded path.

On Remote SSH the History is on the remote host, under `~/.vscode-server/`.

## Limits

- Local to that machine and user profile. A clone on another computer has none of it.
- VS Code prunes old entries. See `workbench.localHistory.maxFileEntries`.
- Untitled buffers are not in History.
- `entries[].source` can contain chat or terminal text. Quote only what the recovery needs.

## Drill

```bash
node <skill>/scripts/code-timeline-recovery.mjs drill
```

The drill lists existing History roots and parses one `entries.json`. It writes nothing.
