---
name: grok-build-send
description: Send a message to a Grok Build agent chat and press Send, over the CDP port opened by the grok-build-cdp skill. Works while the window is unfocused. Refuses to overwrite a draft or to click while the chat is generating, and confirms the message landed as a new user row. Windows and Linux. Use to deliver a prompt, a drill message, or a follow-up into a Grok Build chat from a script or another agent.
---

# Grok Build: send a message to the agent

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

```
scripts/grok-build-send.mjs state
scripts/grok-build-send.mjs new-chat
scripts/grok-build-send.mjs send "text" [--new-chat] [--wait-idle 600] [--dry-run] [--port 9334]
```

## How it works (Grok Build 3.35.4, Windows, verified)

The window is driven through CDP `Input` events, which do not need window focus.

1. **Find the visible chat.** Composer `.ui-prompt-input-editor__input[contenteditable="true"]` (a ProseMirror
   editor) and toolbar `[data-component="prompt-input-toolbar-right"]`, both filtered to `offsetParent !== null`.
2. **Guard the draft.** If the composer holds text, stop. The script never overwrites what someone typed.
3. **Guard generation.** While the chat is generating, the toolbar's right button reads `Stop generation`.
   The script waits up to `--wait-idle` seconds and never clicks that button.
4. **Insert.** Click into the editor, then `Input.insertText`. Setting `textContent` from script does not reach
   ProseMirror's state; real input does. The script reads the editor back and stops if it differs.
5. **Send.** With text present, the right button reads `Send message` (empty composer: `Start voice chat`).
   The script clicks `button[aria-label="Send message"]` with `Input.dispatchMouseEvent`.
6. **Confirm.** Poll up to 20 s for a new row `[data-react-transcript-row-kind="human"]` containing the text.
   Prints `SENT: new user row ...` and exits 0.

`new-chat` clicks the sidebar button `aria-label="New Agent"` and waits for an empty composer with no user rows.

## Drill

```bash
node <skill>/scripts/grok-build-send.mjs send "CDP send drill: reply with the single word pong and do nothing else." --new-chat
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

## Limits

- Sends to the chat that is visible in the window. Use `new-chat` or switch chats first.
- Multi-line text: `Input.insertText` keeps newlines; sending is still one click.
- Linux: same CDP calls; not yet drilled on a signed-in Linux window.
- A message sent this way is a normal user turn in that chat. Do not use it to approve actions on someone's behalf.
