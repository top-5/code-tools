# AGENTS: grok-build-cdp

Public repo of agent skills for scripting the Grok Build desktop app. Skills live in `skills/<name>/SKILL.md`
with their scripts in `skills/<name>/scripts/`, which is the layout `npx skills add top-5/grok-build-cdp` discovers.

| Skill | Use it when |
|---|---|
| [`grok-build-cdp`](skills/grok-build-cdp/SKILL.md) | CDP is refused or down, after an app update, or before any window automation: `latest`, `inspect`, `patch`, restart, run `verify`. Catalog: [`patches/catalog.json`](patches/catalog.json) |
| [`grok-build-send`](skills/grok-build-send/SKILL.md) | A window or chat must be targeted over CDP: `targets`, then `send "text" --session <id>`. `--no-switch` / `--queue` / `--force` are optional. |
| [`grok-build-agent-host`](skills/grok-build-agent-host/SKILL.md) | Any session must be listed, created, watched, asked, or read without switching the window: `sessions`, `create`, `watch`, `attach`, `ask`, `reply`. Protocol: [`PROTOCOL.md`](skills/grok-build-agent-host/PROTOCOL.md) |
| [`grok-build-terminal`](skills/grok-build-terminal/SKILL.md) | The in-app terminal must be opened, typed into, or clip-screenshotted over CDP: `open`, `run`, `screenshot --out path`. |
| [`grok-build-inspect`](skills/grok-build-inspect/SKILL.md) | The live agent screen must be read without clicking: composer, draft length, generating, transcript rows, sidebar chats. |
| [`grok-build-screenshot`](skills/grok-build-screenshot/SKILL.md) | A PNG of the window, or a clipped CSS selector, is needed: `--out path [--selector css]`. |
| [`grok-build-input`](skills/grok-build-input/SKILL.md) | Mouse or keys must be sent over CDP `Input`: `click`, `move`, `insert`, `key`. Drill is read-only. |
| [`grok-build-cdp-inventory`](skills/grok-build-cdp-inventory/SKILL.md) | After an update, or before a new CDP skill: `/json/version`, `/json/list`, protocol domains, page schema. |
| [`grok-build-runtime`](skills/grok-build-runtime/SKILL.md) | Runtime hooks are needed: `Runtime.addBinding`, `Debugger.enable`, `Page.addScriptToEvaluateOnNewDocument`. |
| [`grok-build-network`](skills/grok-build-network/SKILL.md) | Renderer HTTP must be listed as host/path only: `listen`, `resources`. No headers or bodies. |
| [`grok-build-screencast`](skills/grok-build-screencast/SKILL.md) | The visible window must be streamed as JPEG frames: `drill`, `frames --out dir`. Acks every frame; heartbeat screenshots for a still window. |
| [`grok-build-record`](skills/grok-build-record/SKILL.md) | A demo recording is needed: periodic screenshots, optional ffmpeg MP4. `drill --out dir`. |
| [`grok-build-diagnostics`](skills/grok-build-diagnostics/SKILL.md) | Performance, memory, process types, and renderer extras must be read without a heap snapshot: `drill`. |

Runnable examples: [`examples/`](examples/README.md). Each subdirectory is one path. See [`examples/AGENTS.md`](examples/AGENTS.md).
CDP surfaces verified on 3.35.11: [`docs/CDP-SURFACES.md`](docs/CDP-SURFACES.md).
Screencast, record sinks, demos, and diagnostics: [`docs/SCREENCAST.md`](docs/SCREENCAST.md).
Security implications of CDP and the agent host socket: [`SECURITY.md`](SECURITY.md).
Upstream protocol: https://chromedevtools.github.io/devtools-protocol/

Rules for changes:

- Scripts are Node >= 22 with no dependencies and run on Windows and Linux.
- Read-only drills never click, type or send. A drill that sends uses a scratch chat.
- When a Grok Build update changes a selector, gate or protocol shape, update `patches/catalog.json`, the script, and the SKILL.md table together, and record the version you verified. Keep `skills/grok-build-cdp/patches/catalog.json` identical to the repo-root copy.
- Never forward the CDP port or the daemon socket beyond the local machine.
