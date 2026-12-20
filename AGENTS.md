# AGENTS: grok-build-cdp

Public repo of agent skills for scripting the Grok Build desktop app. Skills live in `skills/<name>/SKILL.md`
with their scripts in `skills/<name>/scripts/`, which is the layout `npx skills add top-5/grok-build-cdp` discovers.

| Skill | Use it when |
|---|---|
| [`grok-build-cdp`](skills/grok-build-cdp/SKILL.md) | CDP is refused or down, after an app update, or before any window automation: patch, restart, run `verify` |
| [`grok-build-send`](skills/grok-build-send/SKILL.md) | A message must go into the chat on screen: `send "text"`, optionally `--new-chat` |
| [`grok-build-agent-host`](skills/grok-build-agent-host/SKILL.md) | Any session must be listed or watched without the window: `sessions`, `watch`, `attach`. Protocol: [`PROTOCOL.md`](skills/grok-build-agent-host/PROTOCOL.md). A completed reply still goes through `grok-build-send`. |

Rules for changes:

- Scripts are Node >= 22 with no dependencies and run on Windows and Linux.
- Read-only drills never click, type or send. A drill that sends uses a scratch chat.
- When a Grok Build update changes a selector, gate or protocol shape, update the script and the SKILL.md table
  together, and record the version you verified.
- Never forward the CDP port or the daemon socket beyond the local machine.
