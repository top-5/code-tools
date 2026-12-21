---
name: grok-build-send
description: Drive a Grok Build window over the CDP port opened by the grok-build-cdp skill. List window targets and sidebar chats, switch to a named session, type a message, and press Send. Works while the window is unfocused. Refuses to overwrite a draft or to click while the chat is generating, and confirms the message landed as a new user row. Windows and Linux. Use to deliver a prompt, a drill message, or a follow-up into a chosen Grok Build chat from a script or another agent.
---

# Grok Build: CDP control of a target chat

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.
Selectors come from `patches/catalog.json` for the 3.35 family, with older-build fallbacks in the same list.

```
scripts/grok-build-send.mjs targets
scripts/grok-build-send.mjs state [--session id] [--chat title] [--window id|title]
scripts/grok-build-send.mjs read [--session id]
scripts/grok-build-send.mjs new-chat
scripts/grok-build-send.mjs send "text" [--session id] [--chat title] [--window id|title]
       [--new-chat] [--wait-idle 600] [--wait-reply 120] [--dry-run] [--port 9334]
```

## Targets

`targets` lists every CDP page that looks like a Grok Build window, the chat currently on screen, and every
sidebar row `a[data-perf-id="glass-sidebar-agent-row"]` with its `sessionId` from the `href`.

`--window` picks a CDP target by id, title, or url. `--session` or `--chat` clicks that sidebar row and waits
until the visible tab id contains the same session UUID. `state` and `read` without those flags stay on the
chat that is already visible.

Switching the visible chat is a real UI action. Do not pass `--session` while another chat is generating
unless that is the intended target.

## How send works (Grok Build 3.35.4, Windows, verified)

The window is driven through CDP `Input` events, which do not need window focus.

1. **Find the target chat.** Optional `--session` / `--chat` first. Composer
   `.ui-prompt-input-editor__input[contenteditable="true"]` (a ProseMirror editor) and toolbar
   `[data-component="prompt-input-toolbar-right"]`, both filtered to `offsetParent !== null`.
2. **Guard the draft.** If the composer holds text, stop. The script never overwrites what someone typed.
3. **Guard generation.** While the chat is generating, the toolbar's right button reads `Stop generation`.
   The script waits up to `--wait-idle` seconds and never clicks that button.
4. **Insert.** Click into the editor, then `Input.insertText`. Setting `textContent` from script does not reach
   ProseMirror's state; real input does. The script reads the editor back and stops if it differs.
5. **Send.** With text present, the right button reads `Send message` (empty composer: `Start voice chat`).
   The script clicks `button[aria-label="Send message"]` with `Input.dispatchMouseEvent`.
6. **Confirm.** Poll up to 20 s for a new row `[data-react-transcript-row-kind="human"]` containing the text.
   Prints `SENT: new user row ...` and exits 0. `--wait-reply` then waits for a new assistant row.

`new-chat` clicks the sidebar button `aria-label="New Agent"` and waits for an empty composer with no user rows.

## Drill

```bash
node <skill>/scripts/grok-build-send.mjs targets
node <skill>/scripts/grok-build-send.mjs send "CDP send drill: reply with the single word pong and do nothing else." --new-chat --wait-reply 120
```

Verified 2026-12-19 on Windows 11, Grok Build 3.35.4:

```
chat="null" buttons=[Model, Grok 4.7 High | Start voice input | Start voice chat] rows=0
send button: Send message
SENT: new user row in "" (rows 0 -> 1); generating=true
```

The agent answered `pong` in that chat.

Reconfirmed 2026-12-20 on the same Windows 3.35.4 window: a new chat received
`CDP send reconfirm: reply with the single word pong-cdp and do nothing else.` and the transcript reply was `pong-cdp`.

`targets` on that same window listed the visible session and the sidebar chats with their session ids.

## Limits

- `--session` / `--chat` switch the visible chat. Use them when the target is not already on screen.
- Multi-line text: `Input.insertText` keeps newlines; sending is still one click.
- Linux: same CDP calls; not yet drilled on a signed-in Linux window.
- A message sent this way is a normal user turn in that chat. Do not use it to approve actions on someone's behalf.
- To send and read the reply with no window switch, use `grok-build-agent-host` `ask` / `reply`.
