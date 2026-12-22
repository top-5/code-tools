# Security

This repo documents local control surfaces for Code-family desktop editors:

1. Chrome DevTools Protocol on localhost. VS Code usually uses `127.0.0.1:9333` after `--remote-debugging-port` or `argv.json` `"remote-debugging-port": "9333"`. Grok Build uses `127.0.0.1:9334` after the CDP patch.
2. The Grok Build agent host daemon socket, which the stock app already opens for the signed-in user.

Both are local. Neither has a password. Any process running as the same user can use them.
Do not forward the CDP port or the daemon socket to another machine, a LAN bind, or a tunnel.

## CDP

Stock VS Code accepts `--remote-debugging-port`, including the persistent `argv.json` key `"remote-debugging-port": "9333"`. Grok Build / Cursor release builds refuse that flag. The Grok patch edits `resources/app/out/main.js` so a plain launch listens on `127.0.0.1:9334`.

Once that port is open, a local client can:

- list window targets and read the live DOM
- run JavaScript in the renderer with `Runtime.evaluate`
- install Runtime bindings and document-start scripts
- type, click, and switch the visible chat
- read the composer draft, transcript, and other on-screen state
- screenshot the window, or stream it with `Page.startScreencast`
- record renderer HTTP with `Network`, including response bodies

That is window-level control of the signed-in app. It is wider than the agent's own tool list.
A CDP client does not go through the agent's permission prompts, hooks, or MCP allowlist.
If the UI can do it, a local CDP client can usually do it too, including actions the user did not type.

The in-app browser tools (`cursor-ide-browser`) are a separate, narrower surface. Those tools drive
the browser tab, and `browser_cdp` denies cookie, storage, permission, download, and target-management
commands. The Grok Build window CDP port is not that browser tab. Treat the patched app port as
unconstrained local UI access.

Implications of enabling CDP:

- Any local malware, script, or other user-session process can read and drive the agent window.
- A shared or multi-user machine is a poor fit. Another logged-in session is out of scope for the
  localhost bind, but any process as this user is in scope.
- The port stays open for the life of the patched process. An app update overwrites `main.js` and
  closes it until `patch` is run again.
- `verify` is read-only. `grok-build-send` types and clicks. Use a scratch chat for drills.

## Agent host protocol

The daemon listens on a local socket only:

- Windows: `\\.\pipe\grok-build-desktop-<user>-<hash>`
- Linux: unix socket, documented as `~/.cursor-agents/daemon.sock`

The daemon refuses TCP. There is no bearer token on the socket. Same-user `net.connect` works.

This is not only "whatever the agent is allowed to do." There are two layers.

### Direct daemon methods

A local client can call daemon methods without starting an agent turn. On schema revision `1` that
includes listing every session, reading transcripts and blobs, creating and deleting sessions,
interrupting turns, writing to a session shell, reading files through `ReadFile`, listing skills and
MCP servers, answering an interaction, and other host methods in
[`skills/grok-build-agent-host/PROTOCOL.md`](skills/grok-build-agent-host/PROTOCOL.md).

Those calls are limited by the daemon API, not by the target agent's tool allowlist. A client that
can open the socket can read another session's transcript even if that session's agent would refuse
to print it.

`UpdateDaemonAuth` carries an access token. These skills do not read or replay tokens.

### A message sent into a session

`SendMessage` starts a normal user turn in that session. The agent that wakes up still has its own
tools, workspace, hooks, and approval prompts. Asking that agent to use `cursor-ide-browser`,
`cursor-app-control`, `cursor-subscriptions`, or `cursor-origin` only works if that session actually
has those tools, and only within that session's permission policy.

So the injected turn is closer to "what that agent is allowed to do." The socket itself is wider
than that. `RespondToInteraction` can also answer an approval the agent is waiting on, which is
another reason the socket is not the same thing as the agent's tool list.

A host send is a real user turn. Do not use it to approve actions on someone's behalf, and do not
interrupt turns you did not start.

## Sharing an agent that has `cursor-*` tools

`cursor-ide-browser`, `cursor-app-control`, `cursor-subscriptions`, and `cursor-origin` are standard
Grok Build / Cursor agent tools. They are not added by this repo. An agent that has them can:

- drive the in-app browser
- move the agent workspace, open files and URLs, create a git repo, rename the chat
- subscribe this conversation to GitHub, Slack, Linear, or Origin events
- read and change Origin-hosted repositories and pull requests, including merge and review

If a local process can type into that agent, through CDP or `SendMessage`, it can ask the agent to
use those tools. The agent may still stop for approval. Auto-run, remembered approvals, and a
permissive session policy widen that path.

CDP can also operate the same UI without asking the agent at all.

## What this repo does

- Skills bind to localhost CDP and the local daemon socket.
- Read-only drills do not click, type, or send.
- Send drills use a scratch session.
- Docs say never to forward the CDP port or the daemon socket.
- `view-image` POSTs local image bytes to the configured `/v1/chat/completions` URL. Keep that URL on a trusted network.

Patch only machines where local processes are allowed to read and drive the signed-in app.
