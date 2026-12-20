---
name: grok-build-agent-host
description: Talk to the Grok Build agent host daemon from any local process, with no CDP and no window. List agent sessions, watch turns start and finish, send a message to any session by id (even one not on screen), and interrupt a turn. Use to deliver a message to another Grok Build session, to monitor agent activity, or when a script or another agent needs session-level control. Windows verified; Linux socket path documented.
---

# Grok Build agent host: sessions, turns, messages from outside the app

Grok Build runs every agent chat in a separate background process, the **agent host daemon**. The window is
only a client of it. The daemon listens on a local socket and speaks a documented RPC service, so any process
running as the same user can list sessions, watch turns and send a message to a session by id. No CDP patch,
no window focus, and the target chat does not need to be visible.

Verified on Windows 11, Grok Build 3.35.4, 2026-12-20: `info`, `sessions`, `watch` and the read-only `drill`
all ran from a plain Node process outside the app.

Script: `scripts/grok-build-agent-host.mjs` (Node >= 22, no dependencies).

```
node grok-build-agent-host.mjs info
node grok-build-agent-host.mjs sessions [--all] [--limit 20]
node grok-build-agent-host.mjs watch [--seconds 30]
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
| State dir | `%USERPROFILE%\.grok\agent-host-daemon\` (`daemon.json` with pid and version, `sessions\`, `hosts\`, `daemon.log`) | `~/.cursor-agents/` or the daemon's agents dir |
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
  - Unary: `POST /agent.v1.AgentHostService/<Method>`, `Content-Type: application/json`, `Connect-Protocol-Version: 1`, body = the request as proto3 JSON (camelCase field names). The response is plain JSON; errors are `{"code","message"}` with HTTP 4xx/5xx.
  - Server streaming (`WatchTurns`, `AttachSession`): `Content-Type: application/connect+json`. Request and response bodies are enveloped: 1 flag byte, 4-byte big-endian length, payload. Flag `0x02` marks the end-of-stream envelope, whose JSON may carry `error`.
- **Handshake.** `GetDaemonInfo` requires `expectedApiSchemaRevision`; daemon 3.35.4 reports `"1"`. Pass `allowNewerSchema: true` so a newer daemon still answers.
- **Caller identity (optional).** Headers `x-agent-host-caller-client-type` and `x-agent-host-caller-client-version` are recorded by the daemon. The script sends them.
- **Auth.** No token. Access is controlled by the socket: the daemon refuses TCP (`tcp listen is not supported ... use a unix socket so only this user can connect`), and on Windows restricts the pipe DACL to the user through its native `auth-win32` addon. A plain `net.connect` from the same user succeeded in testing.

### Methods (79 in daemon 3.35.4)

Session and turn methods a client usually needs:

| Method | Kind | Request (proto3 JSON) | Response |
|---|---|---|---|
| `GetDaemonInfo` | unary | `expectedApiSchemaRevision`, `desiredLocalLoopEnabled`, `allowNewerSchema?` | `daemonVersion`, `apiSchemaRevision`, `listenAddress`, `processPid`, `runningSessionCount`, `capabilities[]`, ... |
| `ListSessions` | unary | `limit?`, `allWorkspaces` (required unless a workspace filter is given), `activeOnly?`, `includeArchived?`, `workspacePathsFilter?` | `sessions[]`: `sessionId`, `status`, `title`, `runningTurnId?`, `requestedModel`, `workspace`, `updatedAt`, ... |
| `SendMessage` | unary | `sessionId`, `text`, `messageId?`, `clientInstanceId?`, `modelId?`, `turnOptions?` | `turnId`, `deliveredAs?` |
| `WatchTurns` | stream | `clientInstanceId` | events `started` / `settled` with `sessionId`, `turnId`, outcome |
| `AttachSession` | stream | `sessionId`, `clientInstanceId`, `lastEventId?`, `turnId?`, ... | session events (transcript stream) |
| `InterruptTurn` | unary | `sessionId`, `turnId`, `reason?` | `interrupted` |
| `CreateSession` | unary | `sessionId`, `clientInstanceId`, `local` or `cloud` location, `sessionOptions?`, ... | new session |
| `ListQueuedTurns`, `CancelQueuedTurn`, `SetSessionTitle`, `RespondToInteraction`, `ListModels` | unary | see daemon bundle | |

`SendMessage` to a session that is mid-turn is queued or delivered according to the daemon's rules; the
response field `deliveredAs` says which. Read it rather than assuming.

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

`sessions` listed this chat as `RUNNING grok-4.7 Mesh registration and CDP patch`.

## 4. Sending to another session

1. `sessions --all` and pick the `sessionId` by title.
2. `send <sessionId> "text"`. The script prints `SENT session=... turn=...`.
3. `watch` shows `started` then `settled` for that session; `AttachSession` streams the reply.

Not yet drilled end to end: `send` from outside the app. Run it first against a scratch session
(create one with the `grok-build-send` skill's `new-chat`, then find its id with `sessions`), and confirm the
message shows in that chat before relying on it.

A message sent this way is a normal user turn in that session. Do not use it to approve actions on
someone's behalf, and do not interrupt turns you did not start.

## 5. Which path to use

| Need | Skill |
|---|---|
| Make the window scriptable at all (CDP) | `grok-build-cdp` |
| Type into the chat that is on screen and press Send | `grok-build-send` |
| Reach any session by id, watch turns, no window needed | `grok-build-agent-host` |

## 6. Scope and limits

- Same user, same machine only. Never forward the socket over the network.
- The protocol is internal to Grok Build and can change between versions. `GetDaemonInfo` reports
  `apiSchemaRevision`; if it is no longer `"1"`, re-check the request shapes in
  `extensions/cursor-agent-host/dist/agent-host-daemon/dist/bin/daemon.cjs` (search `AgentHostService={typeName:`).
- Linux: the script's socket discovery is written from the daemon's help text and has not been run on a Linux
  install yet. Pass `--pipe` if discovery fails.
