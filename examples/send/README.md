# CDP send examples

Needs CDP on `127.0.0.1:9334`.

```bash
node examples/send/run.mjs
node examples/send/run.mjs --session <sessionId> --text "reply with the single word pong and do nothing else."
```

The default run lists windows and sidebar chats. Passing `--session` and `--text` types into that chat and presses Send.
Optional `--no-switch`, `--queue`, and `--force` are passed through to the send script.
