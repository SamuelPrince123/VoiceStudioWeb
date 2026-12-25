import test from "node:test";
import assert from "node:assert/strict";
import { splitScript, wavFromSamples, joinSamples } from "../web/audio.js";
import { pack } from "../worker/pack.mjs";
import { handle } from "../worker/index.mjs";

const env = {
  ALLOWED_ORIGIN: "https://example.github.io", APP_ACCESS_CODE: "test-code",
  FISH_API_KEY: "fish-test", MURF_API_KEY: "murf-test", MURF_FREE_TRIAL_ONLY: "true"
};
function req(path, form, code = "test-code") {
  return new Request("https://worker.example" + path, {
    method: form ? "POST" : "GET", body: form,
    headers: { Origin: env.ALLOWED_ORIGIN, "X-App-Code": code }
  });
}
function generation(backup = true) {
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(64)], { type: "audio/wav" }), "voice.wav");
  form.append("transcript", "Hello there.");
  form.append("text", "A new sentence.");
  form.append("consent", "true");
  form.append("allowFallback", String(backup));
  form.append("murfVoiceId", "cln_test");
  return form;
}
test("sections preserve text and stay under the limit", () => {
  const text = "A sentence to read. ".repeat(100).trim();
  const sections = splitScript(text);
  assert.ok(sections.length > 1);
  assert.ok(sections.every(s => s.length <= 700));
  assert.equal(sections.join(" "), text);
});
test("WAV header and joined samples", async () => {
  const samples = joinSamples([Float32Array.of(0.5), Float32Array.of(-0.5)]);
  const bytes = new Uint8Array(await wavFromSamples(samples).arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), "RIFF");
  assert.equal(bytes.length, 44 + samples.length * 2);
});
test("MessagePack encodes binary as binary", async () => {
  const bytes = new Uint8Array(await pack({ audio: Uint8Array.of(1, 2) }).arrayBuffer());
  assert.deepEqual([...bytes], [0x81, 0xa5, 97, 117, 100, 105, 111, 0xc4, 2, 1, 2]);
});
test("connection requires the configured origin and code", async () => {
  assert.equal((await handle(req("/api/status", null, "wrong"), env)).status, 401);
  assert.equal((await handle(new Request("https://worker.example/api/status"), env)).status, 403);
  const res = await handle(req("/api/status"), env);
  assert.deepEqual(await res.json(), { fish: true, murf: true });
});
test("free Fish request is used first", async () => {
  const calls = [];
  const res = await handle(req("/api/generate", generation()), env, async (url, options) => {
    calls.push(url);
    assert.equal(options.headers.model, "s3-pro-free");
    return new Response("audio");
  });
  assert.equal(res.headers.get("X-Voice-Provider"), "Fish Audio");
  assert.equal(calls.length, 1);
});
test("backup runs only after an eligible failure and explicit opt-in", async () => {
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    return url.includes("fish.audio") ? new Response(null, { status: 429 }) : new Response("audio");
  };
  const res = await handle(req("/api/generate", generation()), env, fetcher);
  assert.equal(res.headers.get("X-Voice-Provider"), "Murf backup");
  assert.equal(calls.length, 2);
  calls.length = 0;
  const off = await handle(req("/api/generate", generation(false)), env, fetcher);
  assert.equal(off.status, 502);
  assert.equal(calls.length, 1);
});
test("invalid Fish credentials never trigger backup", async () => {
  let count = 0;
  const res = await handle(req("/api/generate", generation()), env, async () => {
    count++; return new Response(null, { status: 401 });
  });
  assert.equal(res.status, 502);
  assert.equal(count, 1);
});
test("backup disabled unless free-trial flag is set", async () => {
  let count = 0;
  const res = await handle(req("/api/generate", generation()), { ...env, MURF_FREE_TRIAL_ONLY: "false" }, async () => {
    count++; return new Response(null, { status: 429 });
  });
  assert.equal(res.status, 502);
  assert.equal(count, 1);
});
