import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../vercel-service/lib/index.mjs";

const env = { ALLOWED_ORIGIN: "https://example.github.io", APP_ACCESS_CODE: "test",
  FISH_API_KEY: "fish", SIXTYDB_API_KEY: "sixty", SIXTYDB_FREE_ONLY: "true",
  MURF_API_KEY: "murf", MURF_FREE_TRIAL_ONLY: "true" };
function request(extra = {}) {
  const form = new FormData();
  for (const [k,v] of Object.entries({ fishVoiceId: "abcdef1234567890", text: "Hello there.",
    consent: "true", allowSixty: "true", sixtyVoiceId: "voice_123", allowFallback: "true",
    murfVoiceId: "cln_test", ...extra })) form.append(k,v);
  return new Request("https://service.example/api/generate", { method: "POST", body: form,
    headers: { Origin: env.ALLOWED_ORIGIN, "X-App-Code": env.APP_ACCESS_CODE } });
}
test("Fish remains first", async () => {
  const calls = [];
  const res = await handle(request(), env, async url => { calls.push(url); return new Response("audio"); });
  assert.equal(res.headers.get("X-Voice-Provider"), "Fish Audio");
  assert.equal(calls.length, 1);
});
test("60dB takes over after Fish limit", async () => {
  const calls = [];
  const res = await handle(request(), env, async (url, options) => {
    calls.push(url);
    if (url.includes("fish.audio")) return new Response(null, { status: 429 });
    assert.equal(url, "https://api.60db.ai/tts-synthesize");
    assert.equal(JSON.parse(options.body).voice_id, "voice_123");
    return new Response("mp3", { headers: { "Content-Type": "audio/mpeg" } });
  });
  assert.equal(res.headers.get("X-Voice-Provider"), "60dB backup");
  assert.equal(res.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(calls.length, 2);
});
test("Murf follows 60dB failure", async () => {
  const calls = [];
  const res = await handle(request(), env, async url => {
    calls.push(url);
    if (url.includes("fish.audio") || url.includes("60db.ai")) return new Response(null, { status: 429 });
    return new Response("audio");
  });
  assert.equal(res.headers.get("X-Voice-Provider"), "Murf backup");
  assert.equal(calls.length, 3);
});
test("60dB requires configuration and consent", async () => {
  for (const [settings, flags] of [[{ ...env, SIXTYDB_FREE_ONLY: "false" }, {}], [env, { allowSixty: "false" }]]) {
    const calls = [];
    await handle(request(flags), settings, async url => {
      calls.push(url);
      return url.includes("fish.audio") ? new Response(null, { status: 402 }) : new Response("audio");
    });
    assert.equal(calls.length, 2);
    assert.ok(calls[1].includes("murf.ai"));
  }
});
test("60dB can follow a denied Fish clone", async () => {
  const form = new FormData();
  for (const [k,v] of Object.entries({ text: "Hello.", consent: "true", allowSixty: "true",
    sixtyVoiceId: "voice_123", backupOnly: "true", fishCreateStatus: "403" })) form.append(k,v);
  const req = new Request("https://service.example/api/generate", { method: "POST", body: form,
    headers: { Origin: env.ALLOWED_ORIGIN, "X-App-Code": env.APP_ACCESS_CODE } });
  const res = await handle(req, env, async url => {
    assert.ok(url.includes("60db.ai")); return new Response("audio");
  });
  assert.equal(res.headers.get("X-Voice-Provider"), "60dB backup");
});
