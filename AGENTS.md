# AGENTS: code-tools

Public repo of agent skills for scripting Code-family desktop editors. Skills live in `skills/<name>/SKILL.md`
with their scripts in `skills/<name>/scripts/`, which is the layout `npx skills add top-5/code-tools` discovers.

Generic `code-*` skills work on VS Code and Grok Build. Pass `--port` and `--window` when more than one editor or window is up.

| Skill | Use it when |
|---|---|
| [`vscode-cdp`](skills/vscode-cdp/SKILL.md) | VS Code CDP must be checked or enabled on localhost, usually 9333. Use `--remote-debugging-port` or `argv.json` `"remote-debugging-port": "9333"`. No patch. |
| [`code-timeline-recovery`](skills/code-timeline-recovery/SKILL.md) | A file was lost to git reset, delete, or overwrite and local History may still have it. |
| [`grok-build-cdp`](skills/grok-build-cdp/SKILL.md) | Grok Build CDP is refused or down: `latest`, `inspect`, `patch`, restart, `verify`. |
| [`code-inventory`](skills/code-inventory/SKILL.md) | After an update, or before a new CDP skill: version, targets, domains, page schema. |
| [`code-screenshot`](skills/code-screenshot/SKILL.md) | A PNG of a workbench window, or a clipped selector, is needed. |
| [`code-input`](skills/code-input/SKILL.md) | Mouse or keys must be sent over CDP `Input`. Drill is read-only. |
| [`code-runtime`](skills/code-runtime/SKILL.md) | Runtime hooks are needed: bindings, Debugger, document-start scripts. |
| [`code-network`](skills/code-network/SKILL.md) | Renderer HTTP must be listed as host/path only. |
| [`code-screencast`](skills/code-screencast/SKILL.md) | The visible window must be streamed as JPEG frames. |
| [`code-record`](skills/code-record/SKILL.md) | A demo recording is needed: periodic screenshots, optional MP4. |
| [`code-diagnostics`](skills/code-diagnostics/SKILL.md) | Performance, memory, process types, and renderer extras must be read. |
| [`grok-build-send`](skills/grok-build-send/SKILL.md) | A Grok Build chat must be targeted over CDP and sent a message. |
| [`grok-build-agent-host`](skills/grok-build-agent-host/SKILL.md) | A Grok Build session must be listed, asked, or read without switching the window. |
| [`grok-build-inspect`](skills/grok-build-inspect/SKILL.md) | The live Grok Build agent screen must be read without clicking. |
| [`grok-build-terminal`](skills/grok-build-terminal/SKILL.md) | The Grok Build in-app terminal must be opened, typed into, or clip-screenshotted. |
| [`view-image`](skills/view-image/SKILL.md) | A local image must be annotated and this agent has no native vision. Use native vision first when it exists. |

Runnable examples: [`examples/`](examples/README.md). CDP surfaces: [`docs/CDP-SURFACES.md`](docs/CDP-SURFACES.md).
Screencast and diagnostics: [`docs/SCREENCAST.md`](docs/SCREENCAST.md). Security: [`SECURITY.md`](SECURITY.md).
Upstream protocol: https://chromedevtools.github.io/devtools-protocol/

Rules for changes:

- Scripts are Node >= 22 with no dependencies and run on Windows and Linux.
- Generic skills stay product-neutral. Grok composer, daemon, and patch stay in `grok-build-*`.
- Read-only drills never click, type or send. A drill that sends uses a scratch chat.
- When a Grok Build update changes a selector, gate or protocol shape, update `patches/catalog.json`, the script, and the SKILL.md table together.
- Never forward a CDP port or the daemon socket beyond the local machine.
