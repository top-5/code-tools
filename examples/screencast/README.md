# Screencast examples

Needs CDP on `127.0.0.1:9334`. Drill acks frames and writes nothing.

```bash
node examples/screencast/run.mjs
node skills/grok-build-screencast/scripts/grok-build-screencast.mjs frames --out %TEMP%\gb-cast --seconds 3
```
