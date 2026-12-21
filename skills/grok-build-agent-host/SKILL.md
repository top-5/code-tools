---
name: grok-build-agent-host
description: Talk to the Grok Build agent host daemon from any local process, with no CDP and no window. Create a session, list agent sessions, watch turns, send a message to a session, and retrieve the assistant reply out of process from the transcript, session blobs, or AttachSession. Windows verified on 3.35.4 and 3.35.11; Linux socket path documented.
---

# Grok Build agent host: sessions, turns, messages from outside the app

Grok Build runs every agent chat in a separate background process, the **agent host daemon**. The window is
only a client of it. The daemon listens on a local socket and speaks Connect over HTTP/2, service
`agent.v1.AgentHostService`. Any process running as the same user can list sessions, watch turns, attach
to a session, send a message, and read the reply. No CDP patch and no window focus are required.

Full protocol, all 79 methods, event shapes, and the send drill: [PROTOCOL.md](PROTOCOL.md).

Verified on Windows 11, Grok Build 3.35.4, 2026-12-20: `info`, `sessions`, `watch`, `attach`, `send`, `ask`,
`reply`, and the read-only `drill` ran from a plain Node process. Outside `SendMessage` completed and the
assistant text came back from the session jsonl.

Script: `scripts/grok-build-agent-host.mjs` (Node >= 22, no dependencies).

```
node grok-build-agent-host.mjs info
node grok-build-agent-host.mjs sessions [--all] [--limit 20]
node grok-build-agent-host.mjs create [--workspace path]
node grok-build-agent-host.mjs watch [--seconds 30]
node grok-build-agent-host.mjs attach <sessionId> [--seconds 30]
node grok-build-agent-host.mjs send <sessionId> "text" [--force]
node grok-build-agent-host.mjs ask <sessionId> "text" [--seconds 120] [--force]
node grok-build-agent-host.mjs reply <sessionId>
node grok-build-agent-host.mjs interrupt <sessionId> <turnId> [reason]
node grok-build-agent-host.mjs drill
  --pipe <path>   use this socket instead of discovering it
```

## 1. The daemon

| Item | Windows (verified) | Linux |
|---|---|---|
| Process | `...\resources\helpers\node.exe ...\extensions\cursor-agent-host\dist\agent-host-daemon\dist\bin\daemon.cjs --listen unix://\\.\pipe\grok-build-desktop-<user>-<hash> ...` | same `daemon.cjs`, unix socket |
| Socket | named pipe `\\.\pipe\grok-build-desktop-<user>-<hash>`; a second pipe `...-<hash>-grep` serves search | default `~/.cursor-agents/daemon.sock` (from the daemon's own help) |
| Discovery | the script reads `--listen` from the running `daemon.cjs` command line | tries the default path, then `ps` |
| State dir | `%USERPROFILE%\.grok\agent-host-daemon\` (`daemon.json` with pid and version, `sessions\`, `daemon.log`) | `~/.cursor-agents/` or the daemon's agents dir |
| Started by | the app, at launch; stays up while the app runs | same |

Find it yourself on Windows:

```powershell
Get-CimInstance Win32_Process | ? { $_.CommandLine -match 'daemon\.cjs --listen' } | % CommandLine
[System.IO.Directory]::GetFiles('\\.\pipe\') | ? { $_ -match 'grok-build-desktop' }
```

VS Code on the same machine may run its own daemon on `\\.\pipe\vscode-agent-host-<hash>`. This skill targets
the Grok Build pipe only.

## 2. Protocol

- **Transport.** HTTP/2 cleartext (h2c) over the local socket. In Node: `http2.connect("http://localhost", { createConnection: () => net.connect(pipePath) })`.
- **RPC.** [Connect protocol](https://connectrpc.com/docs/protocol), service `agent.v1.AgentHostService`.
  - Unary: `POST /agent.v1.AgentHostService/<Method>`, `Content-Type: application/json`, `Connect-Protocol-Version: 1`, body = the request as proto3 JSON (camelCase). The response is plain JSON; errors are `{"code","message"}` with HTTP 4xx/5xx.
  - Server streaming (`WatchTurns`, `AttachSession`, `WatchSessions`, ...): `Content-Type: application/connect+json`. Bodies are enveloped: 1 flag byte, 4-byte big-endian length, payload. Flag `0x02` marks the end-of-stream envelope.
- **Handshake.** `GetDaemonInfo` requires `expectedApiSchemaRevision`; daemon 3.35.4 and 3.35.11 report `"1"`. Pass `allowNewerSchema: true`.
- **Auth.** No token on the socket. The daemon refuses TCP. A plain `net.connect` from the same user succeeded.

Methods a client usually needs:

| Method | Kind | Request | Response |
|---|---|---|---|
| `GetDaemonInfo` | unary | `expectedApiSchemaRevision`, `desiredLocalLoopEnabled`, `allowNewerSchema?` | `daemonVersion`, `apiSchemaRevision`, `processPid`, `runningSessionCount`, `capabilities[]` |
| `ListSessions` | unary | `allWorkspaces: true` unless a workspace filter is set; `limit?`, `activeOnly?` | `sessions[]` |
| `WatchTurns` | stream | `clientInstanceId` | `ready`, then `turn.started` / `turn.settled` |
| `AttachSession` | stream | `sessionId`, `clientInstanceId`, `lastEventId?` | `turnStarted`, `interactionUpdate`, `turnSettled`, ... |
| `SendMessage` | unary | `sessionId`, `text`, `messageId?`, `requestedModel?`, `modelId?` | `turnId`, `deliveredAs?` |
| `InterruptTurn` | unary | `sessionId`, `turnId`, `reason?` | `interrupted` |

The other 73 methods are listed in PROTOCOL.md.

## 3. Drill (read-only)

```bash
node <skill>/scripts/grok-build-agent-host.mjs drill
```

Result on gundam, 2026-12-20:

```
PASS  daemon answers  pid=68248  version=1.0.0  schema=1  running=3
PASS  sessions listed  1
PASS  WatchTurns stream open for 5 s  events=1

RESULT: PASS
```

## 4. Sending and retrieving a reply

Two paths can put a user message into a chat and get the answer back.

| Path | What it does |
|---|---|
| CDP (`grok-build-send`) | Switches the window to the target chat, types, presses Send, can wait for the assistant row. |
| Agent host (`ask` / `reply`) | Sends to a session id with no window switch. Reads the reply from the session jsonl, from `GetSessionBlobs` for a host-created session, or from live `AttachSession` `textDelta`s. |

Outside `SendMessage` recipe that completed on 3.35.4:

1. Omit `clientInstanceId`. A made-up id has no auth slot and the turn fails signed-out.
2. Send no `x-agent-host-caller-client-*` headers. Glass 3.35.4 headers produced `Update Required` / `Outdated Client`.
3. Pass `requestedModel` / `modelId` `grok-4.7`. An idle session row often omits `requestedModel`, and a send with no model routed as `composer-2.5-fast`.

```bash
node <skill>/scripts/grok-build-agent-host.mjs ask <sessionId> "reply with the single word pong and do nothing else."
node <skill>/scripts/grok-build-agent-host.mjs reply <sessionId>
```

`ask` prints `ACCEPTED` with the `turnId`, then waits until the stored assistant text changes or the turn settles.
`reply` prints the last assistant text. Window chats write
`%USERPROFILE%\.grok\agent-host-daemon\projects\<workspace>\agent-transcripts\<sessionId>\<sessionId>.jsonl`.
A session created through the daemon (`create`) keeps the conversation in session blobs instead. `reply` then
reads `AttachSession` `conversationState.rootPromptMessagesJson` and fetches those ids with `GetSessionBlobs`.
Idle `AttachSession` replay of a finished turn currently shows `conversationState` then `turnSettled`, without
the earlier `textDelta`s. A live attach during the turn can see `interactionUpdate.textDelta`.

HTTP 200 from `SendMessage` is acceptance. `ask` is the command that waits for the reply.
A busy session queues the new turn (`deliveredAs` contains `QUEUE`). `--force` interrupts `runningTurnId` first, then sends.

A message sent this way is a normal user turn in that session. Do not use it to approve actions on someone's
behalf, and do not interrupt turns you did not start. Use a scratch session for drills.

## 5. Which path to use

| Need | Skill |
|---|---|
| Make the window scriptable at all (CDP) | `grok-build-cdp` |
| List windows and chats, switch the visible chat, type, press Send | `grok-build-send` |
| Send to a session id and read the reply with no window switch | `grok-build-agent-host` |
| Read the live screen, screenshot, inventory CDP, Runtime hooks, renderer Network | `grok-build-inspect`, `grok-build-screenshot`, `grok-build-cdp-inventory`, `grok-build-runtime`, `grok-build-network` |

## 6. Scope and limits

- Same user, same machine only. Never forward the socket over the network.
- The protocol is internal to Grok Build and can change between versions. `GetDaemonInfo` reports
  `apiSchemaRevision`; if it is no longer `"1"`, re-check PROTOCOL.md against
  `extensions/cursor-agent-host/dist/agent-host-daemon/dist/bin/daemon.cjs` (search `AgentHostService={typeName:`).
- Linux: socket discovery is written from the daemon's help text and has not been run on a Linux install yet.
  Pass `--pipe` if discovery fails.
- This skill does not read or replay access tokens.
- One scratch session that received earlier failed host drills still returns signed-out. Use a session whose last host turn completed.
