# AGENTS: examples

Runnable Node examples for the code-tools skills. Each subdirectory is one path.
Scripts are Node >= 22, no dependencies, and call the skill scripts in `../skills/`.

| Directory | What it runs | Safe default |
|---|---|---|
| [`cdp/`](cdp/) | Grok Build `status`, `latest`, `inspect` | read-only |
| [`vscode-cdp/`](vscode-cdp/) | VS Code CDP `drill` on 9333 | read-only |
| [`code-timeline-recovery/`](code-timeline-recovery/) | History `drill` | read-only |
| [`send/`](send/) | Grok CDP `targets` | read-only; `send` needs `--session` and `--text` |
| [`agent-host/`](agent-host/) | daemon `drill`, `sessions`, `create`, `ask`, `reply` | `drill` is read-only; `ask` starts a real turn |
| [`terminal/`](terminal/) | Grok terminal `state` | read-only |
| [`inspect/`](inspect/) | Grok inspect `drill` | read-only |
| [`code-screenshot/`](code-screenshot/) | window PNG | writes a file; no click |
| [`code-input/`](code-input/) | input `drill` | read-only |
| [`code-inventory/`](code-inventory/) | inventory `drill` | read-only |
| [`code-runtime/`](code-runtime/) | runtime `drill` | temporary binding, then removed |
| [`code-network/`](code-network/) | network `drill` | hosts/paths only |
| [`code-screencast/`](code-screencast/) | screencast `drill` | acks frames; writes nothing |
| [`code-record/`](code-record/) | record `drill` | writes JPEGs of the live window |
| [`code-diagnostics/`](code-diagnostics/) | diagnostics `drill` | read-only |
| [`view-image/`](view-image/) | view-image `drill` | writes a 1x1 PNG to temp; needs a vision endpoint |

Pass `--port` and `--window` when VS Code and Grok Build are both up.
Use a scratch session for any send. Do not send into a live owner chat.
