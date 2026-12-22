---
name: view-image
description: Annotate a local image. Use native vision when the agent can already see the file. Otherwise POST the bytes to a local or remote OpenAI-compatible vLLM endpoint and return the model text. Use when a screenshot, PNG, or photo must be described, OCR'd, or reviewed and the current model has no view_image tool.
---

# View image

Two ways to look at a local image:

1. **Native.** If this agent already has vision (`view_image`, or a Read of a png/jpg/gif/webp that returns pixels), use that. Do not call the script.
2. **HTTP.** If the agent cannot see images, run the script. It reads the local file, POSTs a `data:` URL to `/v1/chat/completions`, and prints the annotation.

```
scripts/view-image.mjs --path image.png [--prompt text] [--url http://host:8002/v1] [--model id] [--max-tokens n]
scripts/view-image.mjs drill [--url http://host:8002/v1]
```

Node >= 22, no dependencies. The image stays on the machine that runs the script. The model may be local or remote.

## Endpoint

`--url` wins. Else `VIEW_IMAGE_URL`, else `VLLM_BASE_URL`, else `http://127.0.0.1:8002/v1`. Several URLs may be comma-separated; the first `/v1/models` that answers is used.

`--model` or `VIEW_IMAGE_MODEL` wins. Else the first model id matching `omni|vision|vl|nemotron`, else the first listed id.

Nemotron / Omni requests send `chat_template_kwargs.enable_thinking = false`. If `content` is empty, the script uses `reasoning`.

Any platform HTTP stack can do the same POST: Node `fetch`, `curl`, or PowerShell `Invoke-RestMethod`. Send bytes as `data:image/png;base64,...`. Do not send `file://` unless the vLLM server is on the same machine and was started with `--allowed-local-media-path`.

## Upstream

- vLLM multimodal chat: https://docs.vllm.ai/en/latest/features/multimodal_inputs/
- OpenAI vision content parts: `image_url` plus `text` in `messages[].content`

## Verified

- 2026-12-21: `drill` against `nvidia/Nemotron-3-Nano-Omni-30B-A3B-Reasoning-NVFP4` on a remote `/v1` endpoint. The 1x1 PNG POST returned `ok`.
- The same endpoint annotated a 128 KB workbench PNG in two sentences.
- `127.0.0.1:8002` was down on that host, so the drill used `--url`.

## Drill

```bash
node <skill>/scripts/view-image.mjs drill --url http://127.0.0.1:8002/v1
```

The drill writes a 1x1 PNG to the temp directory and asks the model to acknowledge the image.

## Limits

- png, jpg, jpeg, gif, webp, bmp. 20 MiB max.
- The annotation is model text, not a measurement.
- Keep a remote vLLM URL on a trusted network. The POST contains the image bytes.
