---
name: grok-build-agent-host
description: Talk to the Grok Build agent host daemon from any local process, with no CDP and no window. List agent sessions, watch turns, and attach to a session's event stream. SendMessage is accepted from outside the app, but on 3.35.4 that turn did not complete; use grok-build-send when the agent must actually reply. Windows verified; Linux socket path documented.
---

# Grok Build agent host: sessions, turns, messages from outside the app

Grok Build runs every agent chat in a separate background process, the **agent host daemon**. The window is
only a client of it. The daemon listens on a local socket and speaks Connect over HTTP/2, service
`agent.v1.AgentHostService`. Any process running as the same user can list sessions, watch turns, and attach
to a session. No CDP patch and no window focus are required.

Full protocol, all 79 methods, event shapes, and the send drill: [PROTOCOL.md](PROTOCOL.md).

Verified on Windows 11, Grok Build 3.35.4, 2026-12-20: `info`, `sessions`, `watch`, `attach`, and the
read-only `drill` ran from a plain Node process. `SendMessage` was accepted and started a turn; that turn
failed. A completed agent reply from outside the app was not achieved. CDP send did complete; see
`grok-build-send`.

Script: `scripts/grok-build-agent-host.mjs` (Node >= 22, no dependencies).

```
node grok-build-agent-host.mjs info
node grok-build-agent-host.mjs sessions [--all] [--limit 20]
node grok-build-agent-host.mjs watch [--seconds 30]
node grok-build-agent-host.mjs attach <sessionId> [--seconds 30]
node grok-build-agent-host.mjs send <sessionId> "text"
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
- **Handshake.** `GetDaemonInfo` requires `expectedApiSchemaRevision`; daemon 3.35.4 reports `"1"`. Pass `allowNewerSchema: true`.
- **Auth.** No token on the socket. The daemon refuses TCP. A plain `net.connect` from the same user succeeded.
- **Turns need the signed-in surface client.** The window registers itself, pushes auth, and holds a surface channel. An outside `SendMessage` can start a turn; on 3.35.4 that turn failed. Details in PROTOCOL.md.

Methods a client usually needs:

| Method | Kind | Request | Response |
|---|---|---|---|
| `GetDaemonInfo` | unary | `expectedApiSchemaRevision`, `desiredLocalLoopEnabled`, `allowNewerSchema?` | `daemonVersion`, `apiSchemaRevision`, `processPid`, `runningSessionCount`, `capabilities[]` |
| `ListSessions` | unary | `allWorkspaces: true` unless a workspace filter is set; `limit?`, `activeOnly?` | `sessions[]` |
| `WatchTurns` | stream | `clientInstanceId` | `ready`, then `turn.started` / `turn.settled` |
| `AttachSession` | stream | `sessionId`, `clientInstanceId`, `lastEventId?` | `turnStarted`, `interactionUpdate`, `turnSettled`, ... |
| `SendMessage` | unary | `sessionId`, `text`, `messageId?`, `requestedModel?` | `turnId`, `deliveredAs?` |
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

## 4. Sending: CDP works, agent host starts a turn that failed

Two paths can put a user message into a chat.

| Path | What was confirmed on 3.35.4 |
|---|---|
| CDP (`grok-build-send`) | Message landed as a user row. Agent replied `pong-cdp`. |
| Agent host `SendMessage` | Daemon returned a `turnId`. `AttachSession` showed the user text appended and the turn started. The turn then settled **FAILED**. No agent reply. |

`SendMessage` drill, scratch sessions only:

1. With `clientInstanceId` set to the skill's own id, the turn failed: `The account that owns this agent signed out`.
2. With `clientInstanceId` omitted, the turn started and failed: `Update Required` / `Outdated Client Error`.
3. Passing `glass` / `3.35.4` caller headers and the session's `grok-4.7` model still failed with `ERROR_OUTDATED_CLIENT`.

The window's own turns on the same daemon completed. HTTP 200 from `SendMessage` is acceptance, not a reply.
`send` prints `ACCEPTED` and tells you to `attach`. Do not treat that as a finished turn.

A message sent this way is a normal user turn attempt in that session. Do not use it to approve actions on
someone's behalf, and do not interrupt turns you did not start.

## 5. Which path to use

| Need | Skill |
|---|---|
| Make the window scriptable at all (CDP) | `grok-build-cdp` |
| Type into the chat that is on screen, press Send, and get a reply | `grok-build-send` |
| List sessions, watch turns, attach to a session, no window needed | `grok-build-agent-host` |

## 6. Scope and limits

- Same user, same machine only. Never forward the socket over the network.
- The protocol is internal to Grok Build and can change between versions. `GetDaemonInfo` reports
  `apiSchemaRevision`; if it is no longer `"1"`, re-check PROTOCOL.md against
  `extensions/cursor-agent-host/dist/agent-host-daemon/dist/bin/daemon.cjs` (search `AgentHostService={typeName:`).
- Linux: socket discovery is written from the daemon's help text and has not been run on a Linux install yet.
  Pass `--pipe` if discovery fails.
- This skill does not read or replay access tokens.
