import test from "node:test";
import assert from "node:assert/strict";
import { splitScript, wavFromSamples, joinSamples } from "../web/audio.js";
import { pack } from "../worker/pack.mjs";
import { handle } from "../worker/index.mjs";
import { webcrypto } from "node:crypto";
globalThis.crypto ??= webcrypto;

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
  assert.ok(splitScript("x".repeat(700) + ". Next sentence.").every(s => s.length <= 700));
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
  const trace = JSON.parse(decodeURIComponent(res.headers.get("X-Voice-Route")));
  assert.deepEqual(trace.map(x => x.outcome), ["rate_limit", "success"]);
  assert.equal(calls.length, 2);
  calls.length = 0;
  const off = await handle(req("/api/generate", generation(false)), env, fetcher);
  assert.equal(off.status, 502);
  assert.equal(calls.length, 1);
});
test("a saved cooldown routes directly to an opted-in backup", async () => {
  const form = generation();
  form.append("skipFish", "true");
  const calls = [];
  const res = await handle(req("/api/generate", form), env, async url => {
    calls.push(url); return new Response("audio");
  });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("murf.ai"));
  assert.equal(JSON.parse(decodeURIComponent(res.headers.get("X-Voice-Route")))[0].outcome, "cooldown");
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
test("private Fish voice can be created without a transcript", async () => {
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(64)], { type: "audio/wav" }), "voice.wav");
  form.append("consent", "true");
  const res = await handle(req("/api/fish/clone", form), env, async (url, options) => {
    assert.equal(url, "https://api.fish.audio/model");
    assert.equal(options.body.get("visibility"), "private");
    assert.equal(options.body.get("texts"), null);
    return Response.json({ _id: "abcdef1234567890", state: "trained" });
  });
  assert.deepEqual(await res.json(), { id: "abcdef1234567890", state: "trained" });
});
test("saved voice generates without a recording or transcript", async () => {
  const form = new FormData();
  form.append("fishVoiceId", "abcdef1234567890");
  form.append("text", "Hello again.");
  form.append("consent", "true");
  const res = await handle(req("/api/generate", form), env, async (url, options) => {
    assert.equal(url, "https://api.fish.audio/v1/tts");
    const bytes = new Uint8Array(await options.body.arrayBuffer());
    assert.ok(new TextDecoder().decode(bytes).includes("reference_id"));
    return new Response("audio");
  });
  assert.equal(res.headers.get("X-Voice-Provider"), "Fish Audio");
});
test("Murf status accepts UUID request IDs and lists completed voices", async () => {
  const id = "341e6b7c-1865-4555-91ae-297efcb3181a";
  const status = await handle(req("/api/murf/status?requestId=" + id), env, async url => {
    assert.ok(url.endsWith("/" + id));
    return Response.json({ status: "COMPLETED", voiceId: "cln_test" });
  });
  assert.equal(status.status, 200);
  const post = new Request("https://worker.example/api/murf/status", {
    method: "POST", headers: { Origin: env.ALLOWED_ORIGIN, "X-App-Code": env.APP_ACCESS_CODE, "Content-Type": "application/json" },
    body: JSON.stringify({ requestId: id })
  });
  assert.equal((await handle(post, env, async () => Response.json({ status: "COMPLETED", voiceId: "cln_test" }))).status, 200);
  const list = await handle(req("/api/murf/voices"), env, async () =>
    Response.json([{ voiceId: "cln_test", displayName: "Voice Studio" }]));
  assert.equal((await list.json()).voices[0].voiceId, "cln_test");
});
test("Murf failures expose documented codes without raw provider data", async () => {
  const res = await handle(req("/api/murf/status?requestId=abc123"), env, async () =>
    Response.json({ status: "FAILED", errorCode: "CONSENT_VOICE_MISMATCH", privateField: "omit" }));
  assert.deepEqual(await res.json(), { status: "FAILED", errorCode: "CONSENT_VOICE_MISMATCH", voiceId: null });
  const last = await handle(req("/api/murf/last"), env, async () =>
    Response.json([{ status: "FAILED", errorCode: "CONSENT_PHRASE_MISMATCH" }]));
  assert.equal((await last.json()).errorCode, "CONSENT_PHRASE_MISMATCH");
});
test("ready backup can generate after Fish clone creation is denied", async () => {
  const form = new FormData();
  for (const [k, v] of Object.entries({ text: "Hello.", consent: "true", allowFallback: "true",
    murfVoiceId: "cln_test", backupOnly: "true", fishCreateStatus: "403" })) form.append(k, v);
  const calls = [];
  const res = await handle(req("/api/generate", form), env, async url => {
    calls.push(url); return new Response("audio");
  });
  assert.equal(res.headers.get("X-Voice-Provider"), "Murf backup");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("murf.ai"));
  assert.equal(JSON.parse(decodeURIComponent(res.headers.get("X-Voice-Route")))[0].outcome, "clone_denied");
});
