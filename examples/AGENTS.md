# AGENTS: examples

Runnable Node examples for the Grok Build skills. Each subdirectory is one path.
Scripts are Node >= 22, no dependencies, and call the skill scripts in `../skills/`.

| Directory | What it runs | Safe default |
|---|---|---|
| [`cdp/`](cdp/) | `status`, `latest`, `inspect` | read-only |
| [`send/`](send/) | CDP `targets` | read-only; `send` needs `--session` and `--text` |
| [`agent-host/`](agent-host/) | daemon `drill`, `sessions`, `create`, `ask`, `reply` | `drill` is read-only; `ask` starts a real turn |
| [`terminal/`](terminal/) | terminal `state` | read-only; `--out` opens the terminal and writes a clip |

Use a scratch session for any send. Do not send into a live owner chat.
