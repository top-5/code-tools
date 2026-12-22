#!/usr/bin/env node
// view-image: annotate a local image with an OpenAI-compatible vision model.
// Node >= 22, no dependencies. Windows and Linux.
//
//   node view-image.mjs --path image.png [--prompt text] [--url http://host:8002/v1] [--model id] [--max-tokens n]
//   node view-image.mjs drill [--url ...]

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const argv = process.argv.slice(2);
const VALUE = new Set(["--path", "--prompt", "--url", "--model", "--max-tokens"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE.has(argv[i - 1]));
const cmd = positional[0] ?? "view";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp" };
const MAX_BYTES = 20 * 1024 * 1024;
const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function bases() {
  const raw = opt("--url", process.env.VIEW_IMAGE_URL || process.env.VLLM_BASE_URL || "http://127.0.0.1:8002/v1");
  return [...new Set(String(raw).split(/[\s,]+/).map((u) => u.trim().replace(/\/$/, "").replace(/\/v1$/, "") + "/v1").filter((u) => u !== "/v1"))];
}

async function pickTarget(urls, wantModel) {
  const errors = [];
  for (const base of urls) {
    try {
      const res = await fetch(`${base}/models`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ids = ((await res.json()).data ?? []).map((m) => m.id).filter(Boolean);
      const model = wantModel || ids.find((id) => /omni|vision|vl|nemotron/i.test(id)) || ids[0];
      if (!model) throw new Error("no models");
      if (wantModel && !ids.includes(wantModel)) throw new Error(`does not serve ${wantModel}`);
      return { base, model };
    } catch (e) {
      errors.push(`${base}: ${e.message}`);
    }
  }
  throw new Error(`no vision endpoint\n  ${errors.join("\n  ")}`);
}

async function view(file, prompt, maxTokens) {
  const abs = path.resolve(file);
  const buf = fs.readFileSync(abs);
  if (buf.length > MAX_BYTES) throw new Error(`file exceeds ${MAX_BYTES} bytes`);
  const mime = MIME[path.extname(abs).toLowerCase()];
  if (!mime) throw new Error(`unsupported image type ${path.extname(abs)}`);
  const target = await pickTarget(bases(), opt("--model", process.env.VIEW_IMAGE_MODEL || ""));
  const body = {
    model: target.model,
    temperature: 0,
    stream: false,
    max_tokens: maxTokens,
    messages: [{
      role: "user",
      content: [
        { type: "image_url", image_url: { url: `data:${mime};base64,${buf.toString("base64")}` } },
        { type: "text", text: prompt },
      ],
    }],
  };
  if (/nemotron|omni/i.test(target.model)) body.chat_template_kwargs = { enable_thinking: false };
  const res = await fetch(`${target.base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 400)}`);
  const json = JSON.parse(text);
  const msg = json.choices?.[0]?.message ?? {};
  const answer = String(msg.content || msg.reasoning || msg.reasoning_content || "").trim();
  if (!answer) throw new Error("model returned no content");
  return { path: abs, bytes: buf.length, mime, endpoint: `${target.base}/chat/completions`, model: target.model, text: answer };
}

let ok = false;
try {
  if (cmd === "drill") {
    const file = path.join(os.tmpdir(), "view-image-drill.png");
    fs.writeFileSync(file, PNG_1X1);
    const report = await view(file, "Reply with the single word ok if you received an image.", 32);
    console.log(JSON.stringify(report, null, 2));
    console.log("RESULT: PASS");
  } else if (cmd === "view") {
    const file = opt("--path");
    if (!file) throw new Error("usage: --path image.png [--prompt text] [--url http://host:8002/v1]");
    const report = await view(file, opt("--prompt", "Describe this image in detail."), Number(opt("--max-tokens", 512)));
    console.log(JSON.stringify(report, null, 2));
  } else {
    throw new Error(`unknown command ${cmd}; use view | drill`);
  }
  ok = true;
} catch (e) {
  console.error("ERROR " + e.message);
}
process.exit(ok ? 0 : 1);
