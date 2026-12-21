# Grok Build agent host protocol

Daemon 3.35.4, schema revision `1`, Windows host gundam, 2026-12-20.
Service `agent.v1.AgentHostService`. 79 methods: 66 unary, 12 server-stream, 1 bidirectional.
Schema revision is also `"1"` on extracted 3.35.11 `daemon.cjs`.

This is the wire protocol the window itself uses. A plain Node process can speak it.
Read methods work. Outside `SendMessage` completes when the caller omits `clientInstanceId`,
sends no glass identity headers, and passes `requestedModel` `grok-4.7`. The reply is then
readable from the session jsonl, or from session blobs when the session was created through the daemon.
See [Sending](#sending-a-user-turn).

## Transport

| Item | Value on gundam, 3.35.4 |
|---|---|
| Process | `resources/helpers/node.exe .../cursor-agent-host/dist/agent-host-daemon/dist/bin/daemon.cjs --listen unix://\\.\pipe\grok-build-desktop-<user>-<hash>` |
| Socket | named pipe `\\.\pipe\grok-build-desktop-maxgo-98a3a46fcb05`; search uses `...-grep` |
| State | `%USERPROFILE%\.grok\agent-host-daemon\` (`daemon.json`, `daemon.log`, `sessions\`) |
| HTTP | HTTP/2 cleartext. Node: `http2.connect("http://localhost", { createConnection: () => net.connect(pipe) })` |
| RPC | Connect protocol, proto3 JSON, camelCase field names |
| Auth on the socket | none. TCP listen is refused (`tcp listen is not supported ... use a unix socket so only this user can connect`). Same-user `net.connect` succeeded. |
| Linux socket | daemon help names `~/.cursor-agents/daemon.sock`; not drilled on a Linux install |

VS Code may run a separate daemon on `\\.\pipe\vscode-agent-host-...`. This document is the Grok Build pipe.

### Unary

`POST /agent.v1.AgentHostService/<Method>`

- `content-type: application/json`
- `connect-protocol-version: 1`
- body: the request object
- success: HTTP 200 and the response object
- failure: HTTP 4xx/5xx and `{"code","message","details?"}`

`GetDaemonInfo` requires `expectedApiSchemaRevision`. Pass `"1"` and `allowNewerSchema: true`.

`ListSessions` requires a workspace filter or `allWorkspaces: true`. Without either, the daemon returns HTTP 400.

### Server streams

`content-type: application/connect+json`

Each message is a 5-byte envelope plus payload:

- byte 0: flags. `0x00` data, `0x02` end of stream
- bytes 1-4: payload length, big-endian
- payload: JSON. The end envelope may contain `{"error":{"code","message"}}`

The request is one enveloped JSON message. The response is a sequence of enveloped events, then an end envelope.

Live `WatchTurns` opens with `{"ready":{}}`. Live `WatchSessions` opens with `{"snapshot":{"sessions":[...]}}`.
Live `AttachSession` replays from the start of the retained event log unless `lastEventId` is set.

### Caller headers

The daemon records these and copies them onto the inference request:

- `x-agent-host-caller-client-type`
- `x-agent-host-caller-client-version`
- `x-agent-host-caller-host-app-name`
- `x-agent-host-caller-host-app-version`
- `x-agent-host-caller-machine-id`
- `x-agent-host-caller-display-brand`
- `x-agent-host-caller-client-instance-id`

`GetDaemonInfo` on this daemon reports `clientType: "glass"`, `clientVersion: "3.35.4"`.

## Live probe, 2026-12-20

| Call | Result |
|---|---|
| `GetDaemonInfo` | 200. pid 68248, daemon 1.0.0, schema 1, 71 capabilities, local loop on |
| `ListSessions` `allWorkspaces` | 200. Session rows include `sessionId`, `status`, `title`, `runningTurnId`, `queuedTurnIds`, `workspace`, `requestedModel`, `lastTurnOutcome` |
| `HasSession` | 200 `{"exists":true}` |
| `ListQueuedTurns` | 200 `{"queueRevision":2}` on an idle scratch session |
| `ListModels` | 200. 57 models, default `default` |
| `ListSkills` | 200. 200 skills on the scratch session |
| `ListMcpServers` | 200. 11 servers |
| `ListHookRuns` | 200 |
| `GetSessionMemory` | 200. `offReason: AGENT_HOST_SESSION_MEMORY_OFF_REASON_DEFAULT_OFF` |
| `WarmUpNetwork` | 200 `{"warmed":true}` |
| `WatchTurns` | stream opened, first event `{"ready":{}}` |
| `WatchSessions` | stream opened, first event a session snapshot |
| `WatchSessionTurnLifecycle` | stream opened, first event `{"ready":{}}` |
| `AttachSession` | stream opened. Idle session replayed `conversationState` then `turnSettled` |
| `GetSessionBlobs` | 200 on 2026-12-21. Base64 ids from `rootPromptMessagesJson` returned the host-native scratch messages, including assistant `pong-queue-b` |
| `GetHistoryTree` | 501 `getHistoryTree is not supported on this host` (`NO_TREE`) |
| `ListWorkspaces` | 501 `This computer cannot list workspaces yet` |

Session status values seen on the wire: `AGENT_HOST_SESSION_STATUS_IDLE`, `AGENT_HOST_SESSION_STATUS_RUNNING`.
Turn outcomes seen: `AGENT_HOST_TURN_OUTCOME_COMPLETED`, `AGENT_HOST_TURN_OUTCOME_FAILED`.

## Sending a user turn

`SendMessage` is a thin wrapper: the daemon builds a user-message action and calls the same path as `SendAction`.

Request that worked as an RPC:

```json
{ "sessionId": "<id>", "text": "...", "messageId": "<uuid>" }
```

Response on an idle session:

```json
{ "turnId": "<uuid>", "deliveredAs": "AGENT_HOST_SEND_DELIVERY_QUEUE" }
```

HTTP 200 means the daemon accepted the message. It does not mean the agent answered.
Confirm with `AttachSession`: `turnStarted`, `interactionUpdate.userMessageAppended`, then `turnSettled`.

### What the outside caller must not do

If `clientInstanceId` is set to an id the daemon has no auth slot for, and the window has already pushed auth,
the turn fails immediately:

```
AGENT_HOST_TURN_OUTCOME_FAILED
Sign in required: The account that owns this agent signed out
```

That happened with `clientInstanceId: "grok-build-agent-host-skill-<pid>"`.
Omitting `clientInstanceId` gets past that check and uses the daemon's active auth.

### Drill results

Scratch session `3c376563-5dc7-4bf5-9228-a0ff5064a04f` ("CDP status check"):

1. CDP send of `CDP send reconfirm: reply with the single word pong-cdp...` completed. Transcript reply: `pong-cdp`.
2. Agent-host `SendMessage` of `Agent-host send drill: ... pong-host ...` returned turn `07c4525f-4153-4312-8bd5-17faee638d5d`, `deliveredAs: QUEUE`.
3. `AttachSession` showed `turnStarted`, `userMessageAppended` with that exact text, then `turnSettled` **FAILED**: `The account that owns this agent signed out`.
4. The visible composer then held that same text as a draft. The transcript still showed only the CDP turn. The failed host message was not written to the session jsonl.
5. Later host sends on this same session still failed signed-out after those drills.

Scratch session `4964f0be-7eed-484d-98a3-cc85f4947a23` ("CDP connection drill"):

6. `clientInstanceId` omitted, no model: turn failed `Update Required`. The daemon had routed the turn as model `composer-2.5-fast`.
7. Caller headers `glass` / `3.35.4` and `requestedModel.modelId = grok-4.7`: turn failed `Outdated Client Error` (`ERROR_OUTDATED_CLIENT`). After that rejection the daemon logged that it would use the CLI identity until restart.
8. Working recipe: omit `clientInstanceId`, send no glass caller headers, pass `modelId` / `requestedModel` `grok-4.7`. Turns completed. Transcript replies included `pong-ask2` through `pong-ask7`. `ask` then printed the jsonl reply.

The window's own CDP turns on the same daemon and the same 3.35.4 build also completed.

`deliveredAs` values in the schema: `UNSPECIFIED`, `QUEUE`, `NOW`, `STEERED`, `INTERRUPTED`.
Idle sends in this drill all returned `QUEUE`.

### Retrieving the reply out of process

Completed turns write:

`%USERPROFILE%\.grok\agent-host-daemon\projects\<workspace>\agent-transcripts\<sessionId>\<sessionId>.jsonl`

`reply` reads the last assistant text from that file. `ask` polls it after `SendMessage` and also attaches
for live `interactionUpdate.textDelta`. Idle `AttachSession` replay of a finished turn currently shows
`conversationState` then `turnSettled`, without the earlier `textDelta`s, so the jsonl is the durable copy
for a window chat.

A session created with `CreateSession` (`origin: host-native`) does not write that jsonl. Its durable copy is
the session blob store. `conversationState.rootPromptMessagesJson` lists the blob ids as base64. Pass those
ids to `GetSessionBlobs`; each `blobs[].data` is base64 JSON with `role` and `content[].text`. Verified
2026-12-21 on scratch session `2a5d1dce-b5ea-4ac7-9528-21d7266a9ecb`: replies `pong-noswitch`,
`pong-queue-a`, and `pong-queue-b`.

## Event shapes used by a client

`WatchTurns` request: `{ "clientInstanceId": "..." }`

`WatchTurns` events:

- `{ "ready": {} }`
- `{ "turn": { "sessionId", "started": { "turnId" } } }`
- `{ "turn": { "sessionId", "settled": { "turnId", "outcome", "detail?", "error?", "interruptedBy?", "stopReason?", "settledAtMs?" } } }`

`AttachSession` request: `{ "sessionId", "clientInstanceId", "lastEventId?", "turnId?", "includeMessageReactions?", "includeSavedConversationState?" }`

`AgentHostSessionEvent` fields: `eventId`, `keepalive`, `historyRevision`, `saved`, and one of
`interactionUpdate`, `conversationState`, `turnStarted`, `turnAwaitingInput`, `turnSettled`,
`interactionResolved`, `subagentStarted`, `backgroundTaskCompleted`, `turnInteractionsSuperseded`,
`messageReactions`.

A user message shows up as:

```json
{ "eventId": "31", "interactionUpdate": { "userMessageAppended": { "userMessage": { "text": "...", "messageId": "..." } } } }
```

`conversationState.rootPromptMessagesJson` holds blob ids, not the transcript text.
Fetch those ids with `GetSessionBlobs` to read the messages. A window chat also writes the readable
transcript under
`%USERPROFILE%\.grok\agent-host-daemon\projects\<workspace>\agent-transcripts\<sessionId>\<sessionId>.jsonl`.
Failed host-send turns in this drill did not add a jsonl line.

## Enums a client reads

| Enum | Values |
|---|---|
| `AgentHostSessionStatus` | 0 UNSPECIFIED, 1 IDLE, 2 RUNNING, 3 AWAITING_INPUT |
| `AgentHostTurnOutcome` | 0 UNSPECIFIED, 1 COMPLETED, 2 INTERRUPTED, 3 FAILED |
| `AgentHostSendDelivery` | 0 UNSPECIFIED, 1 QUEUE, 2 NOW, 3 STEERED, 4 INTERRUPTED |
| `AgentHostTurnStopReason` | 0 UNSPECIFIED, 1 MAX_STEPS_REACHED, 2 CLIENT_QUIT |
| `AgentHostTurnInterruptInitiator` | 0 UNSPECIFIED, 1 USER_STOP, 2 FOLLOW_UP, 3 CLIENT_ERROR, 4 HOST |
| `AgentHostSessionMemoryOffReason` | 0 UNSPECIFIED, 1 UNAVAILABLE, 2 DISABLED, 3 USER_OFF, 4 DEFAULT_OFF |
| `AgentHostSkillSource` | 0 UNSPECIFIED, 1 USER, 2 WORKSPACE, 3 NESTED_WORKSPACE, 4 TEAM, 5 BUILT_IN, 6 PLUGIN |
| `AgentHostMcpServerStatus` | 0 UNSPECIFIED, 1 LOADING, 2 CONNECTED, 3 NEEDS_AUTH, 4 ERROR, 5 DISABLED, 6 NOT_APPROVED, 7 BLOCKED, 8 IDLE |

JSON uses the protobuf enum name, for example `AGENT_HOST_SESSION_STATUS_IDLE`.

## Session row

`AgentHostSession` fields: `sessionId`, `status`, `lastEventId`, `forkedFromSessionId`, `parent`, `title`,
`updatedAt`, `modelId`, `runningTurnId`, `queuedTurnIds`, `queueRevision`, `workspace`, `lastTurnOutcome`,
`requestedModel`, `marks`, `sideChat`, `lastTurnStopReason`, `createdAt`, `local` or `cloud`,
`memoryEnabled`, `kind`, `managerSessionId`.

`requestedModel` on a live grok-4.7 session:

```json
{ "modelId": "grok-4.7", "parameters": [
  { "id": "context", "value": "256k" },
  { "id": "reasoning_effort", "value": "high" },
  { "id": "fast", "value": "false" }
] }
```

## All 79 methods

Field lists are the daemon's compact protobuf schemas, snake_case. `?` optional, `*` repeated, `#N` nested message.
JSON on the wire uses camelCase (`session_id` → `sessionId`).

| Method | Kind | Request fields | Response fields |
|---|---|---|---|
| `CreateSession` | unary | 1 session_id 9, 2 initial_history #0?, 3 session_options #1?, 4 client_instance_id 9, 5 side_chat #2?, 6 local #3 location, 7 cloud #4 location, 8 initial_message_reactions #5* | CreateAgentHostSessionResponse |
| `ForkSession` | unary | 1 session_id 9, 2 through_turn_id 9?, 3 workspace #0?, 5 parent_session_id 9?, 6 clear_working_state 8, 7 fork_session_id 9?, 8 requested_model #1?, 9 mode #2?, 10 title 9? | 1 session_id 9, 2 seed_turn_count 13?, 1000 copied #0 |
| `CreateSideChat` | unary | 1 parent_session_id 9, 2 session_id 9?, 3 through_turn_id 9? | 1 session_id 9, 2 seed_turn_count 13, 3 anchor_message_id 9 |
| `ListSessions` | unary | 1 include_children 8?, 2 parent_session_id 9?, 3 limit 13?, 4 workspace_paths_filter 9*, 5 match_any_workspace_root 8, 6 owner_client_instance_id 9?, 7 include_owner_unrooted_sessions 8?, 8 all_workspaces 8?, 9 updated_before_ms 4?, 10 updated_before_session_id 9?, 11 active_only 8?, 12 include_archived 8?, 1000 session_id 9?, 13 local #0 location, 14 cloud #1 location, 15 kinds #2* | ListAgentHostSessionsResponse |
| `HasSession` | unary | 1 session_id 9 | 1 exists 8 |
| `WatchSessions` | server-stream | 1 workspace_paths_filter 9*, 2 match_any_workspace_root 8, 3 owner_client_instance_id 9?, 4 include_owner_unrooted_sessions 8?, 5 all_workspaces 8?, 6 include_archived 8?, 7 include_side_chats 8?, 8 local #0 location, 9 cloud #1 location, 10 kinds #2* | WatchAgentHostSessionsEvent |
| `ListWorkspaces` | unary | ListAgentHostWorkspacesRequest | 1 workspaces #0* |
| `ListCloudRepositories` | unary | 1 client_instance_id 9, 2 search 9?, 3 limit 13? | 1 repositories #0*, 2 sources #1* |
| `ListSkills` | unary | 1 session_id 9, 2 workspace_paths 9*, 3 refresh 8, 4 client_instance_id 9 | 1 skills #0*, 2 scan_errors #1*, 3 workspace_paths 9* |
| `ListHookRuns` | unary | ListAgentHostHookRunsRequest | 1 runs #0* |
| `ClearHookRuns` | unary | 1 ids 9* | ClearAgentHostHookRunsResponse |
| `ListModels` | unary | 1 refresh 8 | 1 models #0*, 2 default_model_id 9? |
| `ResolveModel` | unary | 1 model_id 9, 2 current_parameters #0*, 3 changed_parameters #0*, 4 max_mode 8 | 1 requested_model #0, 2 unapplied_parameter_ids 9* |
| `ListLlmGatewayAvailableModels` | unary | 1 client_instance_id 9, 2 available_models_request 12, 3 request_id 9? | 1 available_models_response 12 |
| `SendMessage` | unary | 1 session_id 9, 2 text 9, 3 model_id 9?, 4 model_details #0?, 5 turn_options #1?, 6 requested_model #2?, 7 message_id 9?, 8 client_instance_id 9? | 1 turn_id 9, 2 delivered_as #0? |
| `SendAction` | unary | 1 session_id 9, 2 action #0, 3 model_id 9?, 4 model_details #1?, 5 turn_options #2?, 6 requested_model #3?, 7 base_history #4?, 8 request_context_decoration #5?, 9 delivery #6?, 10 replace_queued_turn_id 9?, 11 client_instance_id 9?, 12 restore_file_checkpoints 8?, 13 only_if_unresumed 8?, 14 base_history_known_turns 13? | 1 turn_id 9, 2 delivered_as #0?, 3 already_resumed 8? |
| `PrewarmTurn` | unary | 1 session_id 9, 2 model_id 9?, 3 model_details #0?, 4 requested_model #1?, 5 turn_options #2?, 6 mode #3, 7 client_instance_id 9?, 8 allow_routed_model 8?, 9 trigger 9? | 1 accepted 8, 2 reason 9?, 3 reused 8 |
| `PrewarmRequestContext` | unary | 1 session_id 9 | PrewarmAgentHostRequestContextResponse |
| `WarmUpNetwork` | unary | WarmUpAgentHostNetworkRequest | 1 warmed 8 |
| `PrewarmWorkspace` | unary | 1 workspace_paths 9*, 2 client_instance_id 9?, 3 drop 8? | 1 warmed 8 |
| `DeleteSession` | unary | 1 session_id 9 | DeleteAgentHostSessionResponse |
| `DeleteSessions` | unary | 1 session_ids 9* | 1 results #0* |
| `InterruptTurn` | unary | 1 session_id 9, 2 turn_id 9, 3 reason 9?, 4 session_tree 8?, 5 initiated_by #0?, 6 stop_reason #1? | 1 interrupted 8 |
| `HoldQueuedTurn` | unary | 1 session_id 9, 2 turn_id 9, 3 held 8 | 1 applied 8 |
| `CancelQueuedTurn` | unary | 1 session_id 9, 2 turn_id 9, 3 reason 9?, 4 initiated_by #0? | 1 cancelled 8 |
| `ReorderQueuedTurns` | unary | 1 session_id 9, 2 turn_ids 9* | ReorderQueuedAgentHostTurnsResponse |
| `EditQueuedTurn` | unary | 1 session_id 9, 2 turn_id 9, 3 user_message #0 edit, 4 shell_command #1 edit | 1 edited 8 |
| `ListQueuedTurns` | unary | 1 session_id 9 | 1 turns #0*, 2 queue_revision 13 |
| `RespondToInteraction` | unary | 1 session_id 9, 2 interaction_id 9, 3 interaction_response #0 answer, 4 exec_approval #1 answer, 5 mcp_elicitation #2 answer | 1 status #0 |
| `WatchSessionInteractions` | server-stream | 1 session_id 9 | 1 snapshot #0 event, 2 state #1 event |
| `WatchSessionBackgroundWork` | server-stream | 1 session_id 9, 2 kind #0?, 3 state #1?, 4 owner_id 9? | 1 snapshot #0 event, 2 state #1 event |
| `WatchSessionTurnLifecycle` | server-stream | 1 session_id 9 | 1 ready #0 event, 2 lifecycle #1 event |
| `WatchTurns` | server-stream | 1 client_instance_id 9 | 1 ready #0 event, 2 turn #1 event |
| `AbortBackgroundWork` | unary | 1 session_id 9, 2 work_id 9 | 1 aborted 8 |
| `AbortAllBackgroundWork` | unary | 1 session_id 9, 2 kind #0?, 3 state #1?, 4 owner_id 9?, 5 suppress_wakeups 8? | 1 aborted_count 13 |
| `WatchAgentHostSessionShellOutput` | server-stream | 1 session_id 9, 2 shell_id 9, 3 include_snapshot 8?, 4 from_output_offset 4? | 1 snapshot #0 event, 2 output #1 event, 3 lifecycle #2 event |
| `WriteAgentHostSessionShellInput` | unary | 1 session_id 9, 2 shell_id 9, 3 data 12 | 1 bytes_accepted 4 |
| `WatchAgentHostShellServedUrls` | server-stream | WatchAgentHostShellServedUrlsRequest | 1 ready #0 event, 2 url #1 event, 3 exit #2 event |
| `AttachSession` | server-stream | 1 session_id 9, 2 last_event_id 4?, 3 background_task_completions_only 8?, 4 client_instance_id 9, 5 turn_id 9?, 6 include_message_reactions 8?, 7 include_saved_conversation_state 8? | 1 event_id 4, 14 keepalive 8?, 1002 history_revision #0?, 16 saved 8?, 2 interaction_update #1 event, 3 conversation_state #2 event, 4 turn_started #3 event, 8 turn_awaiting_input #4 event, 9 turn_settled #5 event, 10 interaction_resolved #6 event, 11 subagent_started #7 event, 12 background_task_completed #8 event, 13 turn_interactions_superseded #9 event, 15 message_reactions #10 event |
| `GetSessionBlobs` | unary | 1 session_id 9, 2 blob_ids 12*, 3 max_response_bytes 4? | 1 blobs #0*, 2 missing_blob_ids 12*, 4 oversize_blob_ids 12*, 3 remaining_blob_ids 12* |
| `PutSessionBlobs` | unary | 1 session_id 9, 2 blobs #0* | PutAgentHostSessionBlobsResponse |
| `ReconcileSessionHistory` | unary | 1 session_id 9, 2 history #0, 3 lacking_blob_ids 12* | 1 result #0, 2 missing_blob_ids 12* |
| `MigrateSessions` | bidi | 1 source_begin #0 frame, 2 blob #1 frame, 3 source_end #2 frame, 4 file_checkpoint #3 frame | 1 result #0 event, 2 summary #1 event, 3 send_source #2 event |
| `ReadFile` | server-stream | 1 path 9, 2 read_offset 4, 3 read_limit 4, 4 cached_mtime_ms 3? | 1 total_bytes 4, 2 mtime_ms 3, 3 chunk #0 result, 4 not_modified #1 result, 5 too_large #2 result |
| `GetDaemonInfo` | unary | 1 expected_api_schema_revision 9, 2 desired_local_loop_enabled 8, 3 allow_newer_schema 8? | 1 daemon_version 9, 2 api_schema_revision 9, 3 local_loop_enabled 8, 4 listen_address 9, 5 process_pid 13, 6 running_session_count 13, 7 build_identity 9, 8 capabilities 9*, 9 api_endpoint 9, 10 previous_exit #0, 11 startup_report #1, 12 orbit_build 8?, 13 client_type 9, 14 client_version 9, 16 forwarded_feature_gate_names 9*, 17 plugin_import_policy #2 |
| `ShutdownDaemon` | unary | 1 reason 9, 2 only_if_idle 8, 3 only_if_no_running_work 8, 4 end_shells 8, 5 stop_limit_ms 13 | 1 shutdown_scheduled 8 |
| `UpdateDaemonAuth` | unary | 1 access_token 9, 2 issued_at_ms 4, 3 expires_at_ms 4?, 4 client_instance_id 9, 5 signed_out 8, 7 selected_team_id 5?, 8 proxy_settings #0?, 9 pushes_team_settings 8 | 1 accepted 8, 2 rejection_reason 9?, 3 privacy_mode #0 |
| `GetAccountUsage` | unary | 1 client_instance_id 9, 2 max_age_ms 13?, 3 client_type 9?, 4 client_version 9? | 1 summary #0?, 2 fetched_at_ms 3, 3 failure #1? |
| `WatchSpaceXAccessTokenRefresh` | server-stream | 1 client_instance_id 9 | 1 ready #0 event, 2 refresh_requested #1 event |
| `WatchDaemonReports` | server-stream | 1 client_instance_id 9 | 1 ready #0 event, 2 report #1 event |
| `SetSessionTitle` | unary | 1 session_id 9, 2 title 9? | SetAgentHostSessionTitleResponse |
| `SetSessionWorkspace` | unary | 1 session_id 9, 2 workspace_paths 9* | SetAgentHostSessionWorkspaceResponse |
| `GetHistoryTree` | unary | 1 session_id 9 | 1 nodes #0*, 2 leaf_node_id 9 |
| `SetHistoryTreeLabel` | unary | 1 session_id 9, 2 node_id 9, 3 label 9 | SetAgentHostHistoryTreeLabelResponse |
| `SetSessionArchived` | unary | 1 session_id 9, 2 archived 8, 3 archived_at_ms 3? | SetAgentHostSessionArchivedResponse |
| `SetSessionPinned` | unary | 1 session_id 9, 2 pinned 8, 3 pinned_at_ms 3? | SetAgentHostSessionPinnedResponse |
| `SetSessionUnread` | unary | 1 session_id 9, 2 unread 8 | SetAgentHostSessionUnreadResponse |
| `SetMessageReaction` | unary | 1 session_id 9, 2 target #0, 3 emoji 9, 4 remove 8 | 1 reactions #0*, 2 wake_dispatched 8, 3 reactions_version 4 |
| `SetSessionMemoryEnabled` | unary | 1 session_id 9, 2 enabled 8 | SetAgentHostSessionMemoryEnabledResponse |
| `SetSessionMemoryPolicy` | unary | 1 session_id 9, 2 policy #0 | SetAgentHostSessionMemoryPolicyResponse |
| `GetSessionMemory` | unary | 1 session_id 9 | 1 enabled 8, 2 off_reason #0? |
| `PauseGoal` | unary | 1 session_id 9 | 1 paused 8 |
| `ResumeGoal` | unary | 1 session_id 9 | 1 resumed 8 |
| `RestoreFileCheckpoints` | unary | RestoreAgentHostFileCheckpointsRequest | 1 paths 9*, 2 turn_in_progress 8, 3 imported_turn_count 13?, 4 pre_daemon_covered_paths 9*, 5 imported_head_intact 8? |
| `OpenAgentHostSurfaceChannel` | server-stream | 1 client_instance_id 9, 2 workspace_paths 9*, 3 handled_kinds 9*, 4 hook_steps 9*, 5 configured_hook_steps #0 | 1 invocation #0 event, 2 heartbeat #1 event, 3 auth_refresh #2 event, 4 callback_cancel #3 event |
| `NotifyAgentHostClientQuitting` | unary | 1 client_instance_id 9, 2 end_owned_work 8? | 1 accepted 8, 2 rejection_reason 9? |
| `RespondAgentHostSurfaceCallback` | unary | 1 callback_id 9, 2 client_instance_id 9, 12 permissions #0 result, 13 conversation_search #1 result, 14 hook #2 result, 15 git #3 result, 16 canvas #4 result, 17 agent_host_plugins #5 result, 18 agent_host_agent_store #6 result, 19 mcp_writer #7 result, 20 cloud_subagent #8 result, 22 saved_model_parameters #9 result, 23 required_global_commands #10 result, 24 find_subagent #11 result, 25 request_context #12 result, 26 http_protocol_settings #13 result, 99 error #14 result | 1 accepted 8 |
| `PushAgentHostSessionPermissions` | unary | 1 session_id 9, 2 client_instance_id 9, 3 permissions #0 | 1 accepted 8 |
| `ListMcpServers` | unary | 1 workspace_paths 9* | 1 servers #0*, 2 hosted_routing_active 8, 3 hosted_listing_error 9? |
| `UpdateMcpServer` | unary | 1 identifier 9, 2 action #0, 3 authorization_code 9?, 4 tool_name 9?, 5 tool_group #1, 6 tool_group_selector #2, 7 workspace_path 9?, 8 approval_key 9? | 1 authorization_url 9?, 2 already_connected 8 |
| `PushAgentHostSurfaceMcpServers` | unary | 1 client_instance_id 9, 2 servers #0* | 1 accepted 8, 2 rejection_reason 9?, 3 left_out 9* |
| `PushAgentHostSurfaceHookSteps` | unary | 1 client_instance_id 9, 2 configured_hook_steps #0 | 1 accepted 8, 2 rejection_reason 9? |
| `PushAgentHostSurfaceTeamSettings` | unary | 1 client_instance_id 9, 2 sign_in_issued_at_ms 4, 3 team_admin_settings 12?, 4 team_repos 12? | 1 accepted 8, 2 rejection_reason 9? |
| `NotifyAgentHostAgentStoreSkillsChanged` | unary | 1 client_instance_id 9 | 1 accepted 8, 2 rejection_reason 9? |
| `NotifyAgentHostSkillsChanged` | unary | 1 client_instance_id 9, 2 paths 9* | NotifyAgentHostSkillsChangedResponse |
| `RegisterAgentHostClient` | unary | 1 client_instance_id 9, 2 enabled_skills #0*, 3 third_party_extensibility 8? | RegisterAgentHostClientResponse |
| `PushAgentHostManagedSkills` | unary | 1 client_instance_id 9, 2 skills #0* | 1 changed 8 |
| `ConfigureCodebaseSnapshots` | unary | 1 client_instance_id 9, 2 enabled 8, 4 lease_ms 13, 5 viewed_session_ids 9* | 1 lease_ms 13 |
| `PushAgentHostClientSettings` | unary | 1 client_instance_id 9, 2 settings #0 | 1 accepted 8, 2 rejection_reason 9? |

## Surface client

The window is a surface client. It registers with `RegisterAgentHostClient`, pushes auth with `UpdateDaemonAuth`,
and holds `OpenAgentHostSurfaceChannel`. Hooks, MCP, permissions, and canvas callbacks travel on that channel
(`RespondAgentHostSurfaceCallback`). An outside process that only calls `SendMessage` is not that client.
`UpdateDaemonAuth` carries an access token; this skill does not read or replay tokens.

## How to re-read the schema

In `daemon.cjs`, search `AgentHostService={typeName:` for the method table, then each request type's
`static $(){return["TypeName|..."` string. `GetDaemonInfo.apiSchemaRevision` is the compatibility check.
