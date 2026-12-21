# Record examples

Needs CDP on `127.0.0.1:9334`. Writes JPEGs of the live window.

```bash
node examples/record/run.mjs
node skills/grok-build-record/scripts/grok-build-record.mjs mp4 --out %TEMP%\gb-record --seconds 2
```
