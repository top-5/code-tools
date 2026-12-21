# Terminal examples

Needs CDP on `127.0.0.1:9334`.

```bash
node examples/terminal/run.mjs
node examples/terminal/run.mjs --out %TEMP%\gb-terminal-only.png
```

Default run prints terminal state. `--out` opens the terminal if needed and writes a clipped PNG of the xterm.
