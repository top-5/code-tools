# AGENTS: grok-build-cdp

Public repo of agent skills for scripting the Grok Build desktop app. Skills live in `skills/<name>/SKILL.md`
with their scripts in `skills/<name>/scripts/`, which is the layout `npx skills add top-5/grok-build-cdp` discovers.

| Skill | Use it when |
|---|---|
| [`grok-build-cdp`](skills/grok-build-cdp/SKILL.md) | CDP is refused or down, after an app update, or before any window automation: `latest`, `inspect`, `patch`, restart, run `verify`. Catalog: [`patches/catalog.json`](patches/catalog.json) |
| [`grok-build-send`](skills/grok-build-send/SKILL.md) | A window or chat must be targeted over CDP: `targets`, then `send "text" --session <id>`. `--no-switch` / `--queue` / `--force` are optional. |
| [`grok-build-agent-host`](skills/grok-build-agent-host/SKILL.md) | Any session must be listed, created, watched, asked, or read without switching the window: `sessions`, `create`, `watch`, `attach`, `ask`, `reply`. Protocol: [`PROTOCOL.md`](skills/grok-build-agent-host/PROTOCOL.md) |
| [`grok-build-terminal`](skills/grok-build-terminal/SKILL.md) | The in-app terminal must be opened, typed into, or clip-screenshotted over CDP: `open`, `run`, `screenshot --out path`. |

Runnable examples: [`examples/`](examples/README.md). Each subdirectory is one path. See [`examples/AGENTS.md`](examples/AGENTS.md).
Security implications of CDP and the agent host socket: [`SECURITY.md`](SECURITY.md).

Rules for changes:

- Scripts are Node >= 22 with no dependencies and run on Windows and Linux.
- Read-only drills never click, type or send. A drill that sends uses a scratch chat.
- When a Grok Build update changes a selector, gate or protocol shape, update `patches/catalog.json`, the script, and the SKILL.md table together, and record the version you verified. Keep `skills/grok-build-cdp/patches/catalog.json` identical to the repo-root copy.
- Never forward the CDP port or the daemon socket beyond the local machine.
