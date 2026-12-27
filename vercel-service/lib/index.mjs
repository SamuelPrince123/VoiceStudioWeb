import { pack } from "./pack.mjs";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
});
const TTSAI_VOICE_ID = "uv_551c05e43027";
const ttsReady = env => Boolean(env.TTSAI_API_KEY);
const REPLICAVOX_VOICE_ID = "clone_fb62eb5f-c725-4b38-87ee-233ce007b323";
const replicaReady = env => Boolean(env.REPLICAVOX_API_KEY && env.REPLICAVOX_FREE_ONLY === "true");
const GIGGY_VOICE_ID = "07a95cb6-e99e-4e92-a8f0-aa29bad122d0";
const giggyReady = env => Boolean(env.GIGGY_API_KEY && env.GIGGY_FREE_ONLY === "true");
const GRADIUM_VOICE_ID = "PlREFhMPAM8Nf5CN";
const sixtyReady = env => Boolean(env.SIXTYDB_API_KEY && env.SIXTYDB_FREE_ONLY === "true");
const validSixty = id => typeof id === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(id);
const backupReady = env => Boolean(env.MURF_API_KEY && env.MURF_FREE_TRIAL_ONLY === "true");
const validVoice = id => /^cln_[A-Za-z0-9_-]{1,120}$/.test(id || "");
const validRequest = id => /^[A-Za-z0-9_-]{1,160}$/.test(id || "");
const validFishVoice = id => /^[A-Za-z0-9_-]{8,80}$/.test(id || "");
function murfAttempt(value) {
  const code = str => typeof str === "string" && /^[A-Z0-9_]{1,80}$/.test(str) ? str : "";
  return { status: code(value.status), errorCode: code(value.errorCode),
    voiceId: validVoice(value.voiceId) ? value.voiceId : null };
}
function traced(response, trace) {
  const headers = new Headers(response.headers);
  headers.set("X-Voice-Route", encodeURIComponent(JSON.stringify(trace)));
  return new Response(response.body, { status: response.status, headers });
}
function audioResponse(upstream, provider, trace, fallbackType = "audio/wav") {
  return traced(new Response(upstream.body, { headers: {
    "Content-Type": upstream.headers.get("Content-Type") || fallbackType, "Cache-Control": "no-store", "X-Voice-Provider": provider
  } }), trace);
}
function outcome(status) {
  if (status === 402) return "payment_limit";
  if (status === 429) return "rate_limit";
  if (status === 401 || status === 403) return "credentials";
  if (status >= 500 || status === 0) return "unavailable";
  return "error";
}
function retrySeconds(response) {
  const seconds = Number(response?.headers.get("Retry-After"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(300, Math.ceil(seconds)) : 0;
}
async function route(request, env, fetcher) {
  const url = new URL(request.url);
  if (url.pathname === "/api/status" && request.method === "GET")
    return json({ fish: Boolean(env.FISH_API_KEY), sixty: sixtyReady(env), gradium: Boolean(env.GRADIUM_API_KEY), giggy: giggyReady(env), replicavox: replicaReady(env), ttsai: ttsReady(env), murf: backupReady(env) });
  if (url.pathname === "/api/ttsai/result" && request.method === "GET") {
    if (!ttsReady(env)) return json({ error: "TTS.ai is not configured." }, 503);
    const id = url.searchParams.get("uuid") || "";
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(id)) return json({ error: "Invalid job ID." }, 400);
    const result = await fetcher("https://api.tts.ai/v1/speech/results/?uuid=" + encodeURIComponent(id), {
      headers: { Authorization: "Bearer " + env.TTSAI_API_KEY }, signal: AbortSignal.timeout(15000)
    });
    if (!result.ok) return json({ error: "TTS.ai result check failed (HTTP " + result.status + ")." }, 502);
    const data = await result.json();
    if (data.status === "failed") return json({ error: "TTS.ai generation failed." }, 502);
    if (data.status !== "completed") return json({ status: "processing" }, 202);
    let audioUrl;
    try { audioUrl = new URL(data.result_url); } catch { return json({ error: "TTS.ai returned no audio URL." }, 502); }
    if (audioUrl.protocol !== "https:" || !["tts.ai", "api.tts.ai"].includes(audioUrl.hostname))
      return json({ error: "Unexpected TTS.ai audio location." }, 502);
    const audio = await fetcher(audioUrl.href, { signal: AbortSignal.timeout(15000) });
    if (!audio.ok) return json({ error: "TTS.ai audio download failed." }, 502);
    return new Response(audio.body, { headers: { "Content-Type": audio.headers.get("Content-Type") || "audio/mpeg",
      "X-Voice-Provider": "TTS.ai backup", "Cache-Control": "no-store" } });
  }
  if (url.pathname === "/api/ttsai/voice" && request.method === "POST") {
    if (!env.TTSAI_API_KEY) return json({ error: "TTS.ai key is not configured. Redeploy after saving it." }, 503);
    if (Number(request.headers.get("Content-Length") || 0) > 3 * 1024 * 1024)
      return json({ error: "Voice clip is too large." }, 413);
    let form;
    try { form = await request.formData(); } catch { return json({ error: "Invalid upload." }, 400); }
    const audio = form.get("audio");
    if (form.get("consent") !== "true" || !audio || typeof audio.arrayBuffer !== "function" || audio.size < 44 || audio.size > 2 * 1024 * 1024)
      return json({ error: "A voice clip and your consent are required." }, 400);
    const upload = new FormData();
    upload.append("file", audio, "reference.wav");
    upload.append("name", "Samuel Voice");
    upload.append("language", "en");
    upload.append("consent_confirmed", "true");
    const res = await fetcher("https://tts.ai/api/v1/user-voices/", {
      method: "POST", headers: { Authorization: "Bearer " + env.TTSAI_API_KEY },
      body: upload, signal: AbortSignal.timeout(60000)
    });
    if (!res.ok) return json({ error: "TTS.ai could not save the voice (HTTP " + res.status + "). Check your account or credits.", upstreamStatus: res.status }, 502);
    const result = await res.json();
    if (!/^uv_[A-Za-z0-9]+$/.test(result.public_id || "")) return json({ error: "TTS.ai did not return a saved voice ID." }, 502);
    return json({ id: result.public_id });
  }
  if (url.pathname === "/api/fish/status" && request.method === "GET") {
    if (!env.FISH_API_KEY) return json({ error: "Fish Audio is not configured." }, 503);
    const id = url.searchParams.get("id");
    if (!validFishVoice(id)) return json({ error: "Invalid saved voice ID." }, 400);
    const res = await fetcher("https://api.fish.audio/model/" + id, {
      headers: { Authorization: "Bearer " + env.FISH_API_KEY }, signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) return json({ error: "Could not check the saved Fish voice (HTTP " + res.status + ")." }, 502);
    const result = await res.json();
    return json({ state: result.state });
  }
  if (url.pathname === "/api/fish/clone" && request.method === "POST") {
    if (!env.FISH_API_KEY) return json({ error: "Fish Audio is not configured." }, 503);
    if (Number(request.headers.get("Content-Length") || 0) > 4 * 1024 * 1024)
      return json({ error: "Voice upload is too large." }, 413);
    let form;
    try { form = await request.formData(); } catch { return json({ error: "Invalid upload." }, 400); }
    if (form.get("consent") !== "true") return json({ error: "Voice storage consent is required." }, 400);
    const audio = form.get("audio");
    if (!audio || typeof audio.arrayBuffer !== "function" || audio.size < 44 || audio.size > 3 * 1024 * 1024)
      return json({ error: "Upload a voice recording under 3 MB." }, 400);
    const upload = new FormData();
    upload.append("type", "tts");
    upload.append("title", "Voice Studio " + crypto.randomUUID().slice(0, 8));
    upload.append("visibility", "private");
    upload.append("train_mode", "fast");
    upload.append("voices", audio, "voice.wav");
    const res = await fetcher("https://api.fish.audio/model", {
      method: "POST", headers: { Authorization: "Bearer " + env.FISH_API_KEY },
      body: upload, signal: AbortSignal.timeout(90000)
    });
    if (!res.ok) return json({ error: "Fish could not create the private voice (HTTP " + res.status + "). Check your Fish account limits.", upstreamStatus: res.status }, 502);
    const result = await res.json();
    if (!validFishVoice(result._id)) return json({ error: "Fish did not return a voice ID." }, 502);
    return json({ id: result._id, state: result.state });
  }
  if (url.pathname === "/api/murf/last" && request.method === "GET") {
    if (!backupReady(env)) return json({ error: "Backup is not configured." }, 503);
    const res = await fetcher("https://api.murf.ai/v1/speech/voices/statuses?limit=1", {
      headers: { "api-key": env.MURF_API_KEY }, signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) return json({ error: "Could not check Murf attempts (HTTP " + res.status + ")." }, 502);
    const result = await res.json();
    const list = Array.isArray(result) ? result : Object.values(result || {}).find(Array.isArray);
    const attempt = list?.find(v => v && typeof v === "object" && v.status);
    if (!attempt) return json({ error: "No recent Murf attempt details were returned." }, 404);
    return json(murfAttempt(attempt));
  }
  if (url.pathname === "/api/murf/voices" && request.method === "GET") {
    if (!backupReady(env)) return json({ error: "Backup is not configured." }, 503);
    const res = await fetcher("https://api.murf.ai/v1/speech/voices/cloned", {
      headers: { "api-key": env.MURF_API_KEY }, signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) return json({ error: "Could not list Murf voices (HTTP " + res.status + ")." }, 502);
    const result = await res.json();
    if (!Array.isArray(result)) return json({ error: "Unexpected Murf voice list." }, 502);
    return json({ voices: result.filter(v => validVoice(v.voiceId)).map(v => ({
      voiceId: v.voiceId, displayName: String(v.displayName || v.tag || "Murf voice").slice(0, 100),
      createdAt: v.createdAt || ""
    })) });
  }
  if (url.pathname === "/api/murf/status" && ["GET", "POST"].includes(request.method)) {
    if (!backupReady(env)) return json({ error: "Backup is not configured." }, 503);
    let id = url.searchParams.get("requestId");
    if (request.method === "POST") {
      try { id = String((await request.json()).requestId || ""); }
      catch { return json({ error: "Invalid request ID." }, 400); }
    }
    if (!validRequest(id)) return json({ error: "Invalid request ID." }, 400);
    const res = await fetcher("https://api.murf.ai/v1/speech/voice-clone-creation-status/" + id, {
      headers: { "api-key": env.MURF_API_KEY }, signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) return json({ error: "Murf status check failed (HTTP " + res.status + ")." }, 502);
    const result = await res.json();
    return json(murfAttempt(result));
  }
  if (request.method !== "POST" || !["/api/generate", "/api/murf/clone"].includes(url.pathname))
    return json({ error: "Page not found." }, 404);
  const size = Number(request.headers.get("Content-Length") || 0);
  if (size > 13 * 1024 * 1024) return json({ error: "Upload is too large." }, 413);
  let form;
  try { form = await request.formData(); } catch { return json({ error: "Invalid upload." }, 400); }
  if (form.get("consent") !== "true") return json({ error: "Voice consent is required." }, 400);
  const audio = form.get("audio");
  const fishVoiceId = String(form.get("fishVoiceId") || "");
  const sixtyId = String(form.get("sixtyVoiceId") || "");
  const allowTts = ttsReady(env) && form.get("skipTts") !== "true";
  const allowReplica = form.get("allowReplica") === "true" && replicaReady(env);
  const allowGiggy = form.get("allowGiggy") === "true" && giggyReady(env);
  const allowGradium = form.get("allowGradium") === "true" && Boolean(env.GRADIUM_API_KEY);
  const allowSixty = form.get("allowSixty") === "true" && sixtyReady(env) && validSixty(sixtyId);
  const allowBackup = form.get("allowFallback") === "true" && backupReady(env) && validVoice(form.get("murfVoiceId"));
  const createStatus = Number(form.get("fishCreateStatus") || 0);
  const backupOnly = (allowBackup || allowSixty || allowGradium || allowGiggy || allowReplica || allowTts) && form.get("backupOnly") === "true" &&
    [-1, 0, 402, 403, 429, 500, 502, 503, 504].includes(createStatus);
  if (fishVoiceId && !validFishVoice(fishVoiceId)) return json({ error: "Invalid saved voice ID." }, 400);
  if (!backupOnly && !fishVoiceId && (!audio || typeof audio.arrayBuffer !== "function" || audio.size < 44 || audio.size > 8 * 1024 * 1024))
    return json({ error: "A valid voice recording under 8 MB is required." }, 400);
  if (url.pathname === "/api/murf/clone") {
    if (!backupReady(env)) return json({ error: "Backup is not configured for a free trial." }, 503);
    const consent = form.get("consentAudio");
    if (!consent || typeof consent.arrayBuffer !== "function" || consent.size < 44 || consent.size > 5 * 1024 * 1024)
      return json({ error: "A consent recording under 5 MB is required." }, 400);
    const upload = new FormData();
    upload.append("tag", "voice-studio-" + crypto.randomUUID().slice(0, 8));
    upload.append("displayName", "Voice Studio");
    upload.append("audio", audio, "reference.wav");
    upload.append("consentAudio", consent, consent.name || "consent.wav");
    const res = await fetcher("https://api.murf.ai/v1/speech/voices/create", {
      method: "POST", headers: { "api-key": env.MURF_API_KEY }, body: upload, signal: AbortSignal.timeout(60000)
    });
    if (!res.ok) return json({ error: "Murf could not start cloning (HTTP " + res.status + "). Check your trial and clone limit." }, 502);
    const result = await res.json();
    return json({ requestId: result.requestId });
  }
  if (!env.FISH_API_KEY && !backupOnly) return json({ error: "Fish Audio is not configured." }, 503);
  const text = String(form.get("text") || "").trim();
  const transcript = String(form.get("transcript") || "").trim();
  if (!text || text.length > 700 || (!backupOnly && !fishVoiceId && !transcript) || transcript.length > 12000)
    return json({ error: "Check the script section and recording transcript lengths." }, 400);
  const trace = [];
  let fish, retryable = false;
  if (backupOnly) {
    trace.push({ provider: "fish", outcome: createStatus === -1 ? "no_voice" : createStatus === 403 ? "clone_denied" : outcome(createStatus), status: Math.max(0, createStatus) });
    retryable = true;
  } else if ((allowBackup || allowSixty || allowGradium || allowGiggy || allowReplica || allowTts) && form.get("skipFish") === "true") {
    trace.push({ provider: "fish", outcome: "cooldown", status: 0 });
    retryable = true;
  } else try {
    const payload = fishVoiceId
      ? { text, format: "wav", reference_id: fishVoiceId }
      : { text, format: "wav", references: [{ audio: new Uint8Array(await audio.arrayBuffer()), text: transcript }] };
    fish = await fetcher("https://api.fish.audio/v1/tts", {
      method: "POST", headers: { Authorization: "Bearer " + env.FISH_API_KEY, model: "s3-pro-free", "Content-Type": "application/msgpack" },
      body: pack(payload), signal: AbortSignal.timeout(90000)
    });
    if (fish.ok) {
      trace.push({ provider: "fish", outcome: "success", status: fish.status });
      return audioResponse(fish, "Fish Audio", trace);
    }
    trace.push({ provider: "fish", outcome: fish.status === 403 ? "access_denied" : outcome(fish.status), status: fish.status, retryAfter: retrySeconds(fish) });
    retryable = [402, 403, 429, 502, 503, 504].includes(fish.status);
  } catch {
    trace.push({ provider: "fish", outcome: "unavailable", status: 0 });
    retryable = true;
  }
  if (retryable && allowSixty && form.get("skipSixty") !== "true") {
    try {
      const res = await fetcher("https://api.60db.ai/tts-synthesize", {
        method: "POST", headers: { Authorization: "Bearer " + env.SIXTYDB_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice_id: sixtyId }), signal: AbortSignal.timeout(90000)
      });
      const result = res.ok ? "success" : outcome(res.status);
      trace.push({ provider: "sixty", outcome: result, status: res.status, retryAfter: retrySeconds(res) });
      if (res.ok) return audioResponse(res, "60dB backup", trace, "audio/mpeg");
    } catch {
      trace.push({ provider: "sixty", outcome: "unavailable", status: 0 });
    }
  }
  if (retryable && allowGradium && form.get("skipGradium") !== "true") {
    try {
      const res = await fetcher("https://api.gradium.ai/api/speech/tts", {
        method: "POST", headers: { "x-api-key": env.GRADIUM_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice_id: GRADIUM_VOICE_ID, output_format: "wav", only_audio: true }),
        signal: AbortSignal.timeout(90000)
      });
      trace.push({ provider: "gradium", outcome: res.ok ? "success" : outcome(res.status), status: res.status, retryAfter: retrySeconds(res) });
      if (res.ok) return audioResponse(res, "Gradium backup", trace);
    } catch {
      trace.push({ provider: "gradium", outcome: "unavailable", status: 0 });
    }
  }
  if (retryable && allowGiggy && form.get("skipGiggy") !== "true") {
    try {
      const res = await fetcher("https://api.giggy.ai/v1/text-to-speech", {
        method: "POST", redirect: "manual",
        headers: { "xi-api-key": env.GIGGY_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice_id: GIGGY_VOICE_ID, mode: "fast", output_format: "mp3_24000_160" }),
        signal: AbortSignal.timeout(90000)
      });
      if (res.status === 303 && res.headers.get("Location")) {
        const audio = await fetcher(res.headers.get("Location"), { signal: AbortSignal.timeout(30000) });
        trace.push({ provider: "giggy", outcome: audio.ok ? "success" : "unavailable", status: audio.status });
        if (audio.ok) return audioResponse(audio, "Giggy backup", trace, "audio/mpeg");
      } else {
        trace.push({ provider: "giggy", outcome: outcome(res.status), status: res.status, retryAfter: retrySeconds(res) });
      }
    } catch {
      trace.push({ provider: "giggy", outcome: "unavailable", status: 0 });
    }
  }
  if (retryable && allowReplica && form.get("skipReplica") !== "true") {
    try {
      const res = await fetcher("https://api.replicavox.com/v1/audio/speech", {
        method: "POST",
        headers: { Authorization: "Bearer " + env.REPLICAVOX_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "replicavox-signature-v1", voice: REPLICAVOX_VOICE_ID, input: text, response_format: "wav" }),
        signal: AbortSignal.timeout(90000)
      });
      trace.push({ provider: "replicavox", outcome: res.ok ? "success" : outcome(res.status), status: res.status, retryAfter: retrySeconds(res) });
      if (res.ok) return audioResponse(res, "Replicavox backup", trace);
    } catch {
      trace.push({ provider: "replicavox", outcome: "unavailable", status: 0 });
    }
  }
  if (retryable && allowTts) {
    try {
      const res = await fetcher("https://tts.ai/api/v1/tts/", {
        method: "POST", headers: { Authorization: "Bearer " + env.TTSAI_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ text, user_voice_id: TTSAI_VOICE_ID, format: "mp3" }),
        signal: AbortSignal.timeout(15000)
      });
      if (res.ok) {
        const job = await res.json();
        if (typeof job.uuid === "string" && /^[A-Za-z0-9_-]{8,100}$/.test(job.uuid)) {
          trace.push({ provider: "ttsai", outcome: "pending", status: 202 });
          return traced(json({ jobId: job.uuid }, 202), trace);
        }
        trace.push({ provider: "ttsai", outcome: "unavailable", status: 0 });
      } else trace.push({ provider: "ttsai", outcome: outcome(res.status), status: res.status, retryAfter: retrySeconds(res) });
    } catch { trace.push({ provider: "ttsai", outcome: "unavailable", status: 0 }); }
  }
  if (!allowBackup || !retryable) {
    if (trace.some(t => t.provider === "ttsai")) {
      return traced(json({ error: "TTS.ai could not generate audio. Check its account and credits." }, 502), trace);
    }
    if (trace.some(t => t.provider === "replicavox")) {
      const last = trace[trace.length - 1];
      return traced(json({ error: "Replicavox could not generate audio" + (last.status ? " (HTTP " + last.status + ")" : "") + ". Check Replicavox configuration and credits." }, 502), trace);
    }
    if (trace.some(t => t.provider === "giggy")) {
      const last = trace[trace.length - 1];
      return traced(json({ error: "Giggy could not generate audio" + (last.status ? " (HTTP " + last.status + ")" : "") + ". Check Giggy configuration and credits." }, 502), trace);
    }
    if (trace.some(t => t.provider === "gradium")) {
      const last = trace[trace.length - 1];
      return traced(json({ error: "Gradium could not generate audio" + (last.status ? " (HTTP " + last.status + ")" : "") + ". Check Gradium configuration and credits." }, 502), trace);
    }
    if (trace.some(t => t.provider === "sixty")) {
      const last = trace[trace.length - 1];
      return traced(json({ error: "60dB could not generate audio" + (last.status ? " (HTTP " + last.status + ")" : "") + ". Check your 60dB voice ID and credits." }, 502), trace);
    }
    const status = fish ? fish.status : 503;
    return traced(json({ error: "Fish Audio could not generate this section (HTTP " + status + "). " +
      (status === 429 ? "The rate or concurrency limit was reached." : status === 402 ? "The provider reported a payment or spend limit." : "Check your API setup or try again later.") }, 502), trace);
  }
  try {
    const murf = await fetcher("https://api.murf.ai/v1/speech/stream", {
      method: "POST", headers: { "api-key": env.MURF_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ voiceId: form.get("murfVoiceId"), text, model: "falcon-2.1" }),
      signal: AbortSignal.timeout(90000)
    });
    trace.push({ provider: "murf", outcome: murf.ok ? "success" : outcome(murf.status), status: murf.status, retryAfter: retrySeconds(murf) });
    if (!murf.ok) return traced(json({ error: "Murf backup could not generate this section (HTTP " + murf.status + "). Check your Murf trial." }, 502), trace);
    return audioResponse(murf, "Murf backup", trace);
  } catch {
    trace.push({ provider: "murf", outcome: "unavailable", status: 0 });
    return traced(json({ error: "Murf backup did not respond. Try again later." }, 503), trace);
  }
}

export async function handle(request, env, fetcher = fetch) {
  const origin = request.headers.get("Origin");
  if (!env.ALLOWED_ORIGIN || origin !== env.ALLOWED_ORIGIN)
    return json({ error: "This website is not configured for this service." }, 403);
  const cors = {
    "Access-Control-Allow-Origin": origin, "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "X-App-Code, Content-Type",
    "Access-Control-Expose-Headers": "X-Voice-Provider, X-Voice-Route"
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  let response;
  if (!env.APP_ACCESS_CODE || request.headers.get("X-App-Code") !== env.APP_ACCESS_CODE)
    response = json({ error: "Access code was not accepted." }, 401);
  else {
    try { response = await route(request, env, fetcher); }
    catch { response = json({ error: "The voice service could not complete the request. Try again later." }, 503); }
  }
  const headers = new Headers(response.headers);
  Object.entries(cors).forEach(([key, value]) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
}
export default { fetch(request, env) { return handle(request, env); } };
