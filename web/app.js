import { splitScript, wavFromSamples, decodeMono, joinSamples } from "./audio.js";
import { readBackup, saveBackup, readRouting, cooling, recordRoute } from "./routing.js";
const el = id => document.getElementById(id);
const backupSettings = readBackup();
el("murfId").value = backupSettings.id || "";
el("enableBackup").checked = Boolean(backupSettings.enabled);
const persistBackup = () => saveBackup(el("murfId").value.trim(), el("enableBackup").checked);
el("murfId").onchange = persistBackup;
el("enableBackup").onchange = persistBackup;
if (location.hash === "#backup") el("backup").open = true;
const connectionStorage = "voice-studio-connection-v1";
const voiceStorage = "voice-studio-fish-voice-v1";
let activeVoiceId = "";
try {
  const savedVoice = localStorage.getItem(voiceStorage) || "";
  if (/^[A-Za-z0-9_-]{8,80}$/.test(savedVoice)) activeVoiceId = savedVoice;
} catch {}
try {
  const saved = JSON.parse(localStorage.getItem(connectionStorage) || "null");
  if (saved) {
    el("endpoint").value = saved.endpoint || el("endpoint").value;
    el("access").value = saved.access || "";
  }
} catch {}
function saveConnection() {
  try {
    localStorage.setItem(connectionStorage, JSON.stringify({
      endpoint: el("endpoint").value.trim(), access: el("access").value.trim()
    }));
  } catch {}
}
let voiceBlob, previewUrl, outputUrl, running = false, stopRequested = false;
let voiceVersion = 0;
const message = (id, text, kind = "") => {
  el(id).textContent = text;
  el(id).className = "status" + (kind ? " " + kind : "");
};
function log(text) {
  const item = document.createElement("li");
  item.textContent = text;
  el("log").append(item);
  el("log").scrollTop = el("log").scrollHeight;
}
function progress(done, total) {
  const percent = total ? Math.round(done * 100 / total) : 0;
  el("bar").style.width = percent + "%";
  el("progress").setAttribute("aria-valuenow", String(percent));
  el("percent").textContent = percent + "% completed · " + done + " of " + total + " sections";
}
function publish(parts) {
  if (!parts.length) return;
  const blob = wavFromSamples(joinSamples(parts));
  outputUrl = URL.createObjectURL(blob);
  el("output").src = outputUrl; el("output").hidden = false;
  el("download").href = outputUrl; el("download").hidden = false;
}
function connection() {
  let url;
  try { url = new URL(el("endpoint").value.trim()); } catch { throw new Error("Enter your service address in Connection settings."); }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
    throw new Error("Use an HTTPS service address.");
  if (url.username || url.password || url.search || url.hash) throw new Error("Use the service address without extra credentials or query text.");
  const code = el("access").value.trim();
  if (!code) throw new Error("Enter your access code in Connection settings.");
  return { base: url.href.replace(/\/$/, ""), code };
}
async function call(path, options = {}, section = 0) {
  const { base, code } = connection();
  const response = await fetch(base + path, { ...options, headers: { ...options.headers, "X-App-Code": code } });
  if (path === "/api/generate") recordRoute(response, section);
  if (!response.ok) {
    let data = {};
    try { data = await response.json(); } catch {}
    const error = new Error(data.error || "Service returned HTTP " + response.status + ".");
    error.upstreamStatus = data.upstreamStatus;
    throw error;
  }
  return response;
}
el("test").onclick = async () => {
  el("test").disabled = true;
  message("connection", "Checking connection…");
  try {
    const data = await (await call("/api/status")).json();
    if (!data.fish) throw new Error("Service connected, but the Fish Audio key is missing.");
    saveConnection();
    message("connection", "Service connected. Fish key configured. " + (data.murf ? "Backup configured." : "Backup not configured."), "good");
    el("settings").open = false;
  } catch (e) { message("connection", e.message, "error"); }
  finally { el("test").disabled = false; }
};
if (el("access").value) el("test").click();
async function readRecording(file, minSeconds = 10, maxSeconds = 60) {
  if (!file) throw new Error("Choose a recording first.");
  if (file.size > 8 * 1024 * 1024) throw new Error("Audio must be 8 MB or smaller.");
  const context = new AudioContext();
  let decoded;
  try { decoded = await context.decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error("This audio file could not be read. Try a WAV or MP3 file."); }
  finally { await context.close(); }
  if (decoded.duration < minSeconds || decoded.duration > maxSeconds) throw new Error("Recording must be " + minSeconds + "–" + maxSeconds + " seconds long.");
  const samples = await decodeMono(await file.arrayBuffer());
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  if (peak < 0.005) throw new Error("This recording is nearly silent. Try a clearer recording.");
  return { blob: wavFromSamples(samples), duration: decoded.duration };
}
el("voice").onchange = async () => {
  const version = ++voiceVersion;
  voiceBlob = undefined;
  el("preview").hidden = true;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  const file = el("voice").files[0];
  if (!file) { message("voiceinfo", activeVoiceId ? "Saved Fish voice selected." : "No recording selected.", activeVoiceId ? "good" : ""); return; }
  activeVoiceId = "";
  message("voiceinfo", "Reading recording…");
  try {
    const result = await readRecording(file);
    if (version !== voiceVersion) return;
    voiceBlob = result.blob;
    previewUrl = URL.createObjectURL(voiceBlob);
    el("preview").src = previewUrl;
    el("preview").hidden = false;
    message("voiceinfo", file.name + " · " + Math.round(result.duration) + " seconds · Ready", "good");
  } catch (e) { if (version === voiceVersion) message("voiceinfo", e.message, "error"); }
};
if (activeVoiceId) message("voiceinfo", "Saved Fish voice selected. Upload a file to create a different voice.", "good");
async function ensureFishVoice() {
  let state = "";
  if (!activeVoiceId) {
    const form = new FormData();
    form.append("audio", voiceBlob, "voice.wav");
    form.append("consent", "true");
    message("voiceinfo", "Creating your private Fish voice…");
    const result = await (await call("/api/fish/clone", { method: "POST", body: form })).json();
    if (!result.id) throw new Error("Fish did not return a saved voice ID.");
    activeVoiceId = result.id;
    state = result.state || "";
    try { localStorage.setItem(voiceStorage, activeVoiceId); } catch {}
  }
  for (let i = 0; i < 60; i++) {
    if (state === "trained") {
      message("voiceinfo", "Private Fish voice ready.", "good");
      return activeVoiceId;
    }
    if (state === "failed") throw new Error("Fish could not create the voice. Check the Fish dashboard before retrying.");
    message("voiceinfo", "Checking your private Fish voice · " + (i + 1) + " of 60…");
    state = (await (await call("/api/fish/status?id=" + encodeURIComponent(activeVoiceId))).json()).state;
    if (state !== "trained") await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error("Your Fish voice is still processing. Try generating again later.");
}
el("script").oninput = () => { el("count").textContent = el("script").value.length.toLocaleString() + " characters"; };
const pendingMurfKey = "voice-studio-pending-murf-v1";
function pendingMurf(value) {
  try {
    if (value === undefined) return localStorage.getItem(pendingMurfKey) || "";
    if (value) localStorage.setItem(pendingMurfKey, value);
    else localStorage.removeItem(pendingMurfKey);
  } catch {}
  return "";
}
function describeMurfAttempt(result) {
  const hints = {
    VOICE_SAMPLE_PROCESSING_FAILED: "Try a different clear recording of only your voice.",
    VOICE_SAMPLE_RATE_TOO_LOW: "Use a recording at 24 kHz or higher.",
    VOICE_SAMPLE_TOO_LONG: "Use a voice sample between 10 seconds and 2 minutes.",
    VOICE_SAMPLE_UNUSABLE: "Use a clear 10-second or longer sample of only your voice.",
    CLONE_LIMIT_REACHED: "Your Murf workspace has reached its clone limit. Check existing voices.",
    CONSENT_NO_SPEECH: "Record the consent sentence clearly in a quiet room.",
    CONSENT_PHRASE_MISMATCH: "Read the displayed consent sentence exactly, without adding or skipping words.",
    CONSENT_VOICE_MISMATCH: "Record both clips with the same speaker, microphone and quiet room.",
    INTERNAL_ERROR: "Murf reported an internal error. Try again later or contact Murf support."
  };
  if (result.status === "FAILED") {
    const code = result.errorCode || "UNKNOWN";
    return "Murf failed · " + code + ". " + (hints[code] || "Check your Murf account or contact support.");
  }
  return "Murf attempt status · " + (result.status || "Unknown") + ".";
}
el("checkMurf").onclick = async () => {
  el("checkMurf").disabled = true;
  message("cloneStatus", "Checking the latest Murf attempt…");
  try {
    const result = await (await call("/api/murf/last")).json();
    message("cloneStatus", describeMurfAttempt(result), result.status === "FAILED" ? "error" : "");
    if (result.status === "COMPLETED" && result.voiceId) {
      el("murfId").value = result.voiceId;
      persistBackup();
      pendingMurf("");
      message("cloneStatus", "Your completed Murf voice was saved. Enable backup permission if needed.", "good");
    }
  } catch (e) { message("cloneStatus", e.message, "error"); }
  finally { el("checkMurf").disabled = false; }
};
el("findMurf").onclick = async () => {
  const button = el("findMurf");
  button.disabled = true;
  el("murfPicker").hidden = true;
  message("cloneStatus", "Looking for existing Murf voices…");
  try {
    const result = await (await call("/api/murf/voices")).json();
    el("murfList").replaceChildren();
    for (const voice of result.voices || []) {
      const option = document.createElement("option");
      option.value = voice.voiceId;
      option.textContent = voice.displayName + (voice.createdAt ? " · " + new Date(voice.createdAt).toLocaleString() : "");
      el("murfList").append(option);
    }
    if (!el("murfList").options.length) throw new Error("No completed voices found yet. Wait a few minutes and check again.");
    el("murfPicker").hidden = false;
    message("cloneStatus", "Choose the voice you just created, then select Use selected voice.");
  } catch (e) { message("cloneStatus", e.message, "error"); }
  finally { button.disabled = false; }
};
el("useMurf").onclick = () => {
  const id = el("murfList").value;
  if (!/^cln_[A-Za-z0-9_-]+$/.test(id)) return;
  el("murfId").value = id;
  persistBackup();
  pendingMurf("");
  el("murfPicker").hidden = true;
  message("cloneStatus", "Murf voice selected and saved. Enable backup permission if it is not checked.", "good");
};
el("createClone").onclick = async () => {
  const button = el("createClone");
  button.disabled = true;
  try {
    connection();
    if (!voiceBlob && !pendingMurf()) throw new Error("Upload your voice recording first.");
    if (!el("consent").checked || !el("enableBackup").checked) throw new Error("Check both voice consent and backup permission first.");
    let requestId = pendingMurf();
    if (!requestId) {
      const file = el("consentFile").files[0];
      if (!file) throw new Error("Choose a consent recording first.");
      const consentAudio = await readRecording(file, 1, 20);
      const form = new FormData();
      form.append("audio", voiceBlob, "voice.wav");
      form.append("consentAudio", consentAudio.blob, "consent.wav");
      form.append("consent", "true");
      message("cloneStatus", "Sending recordings to Murf…");
      const created = await (await call("/api/murf/clone", { method: "POST", body: form })).json();
      if (!created.requestId) throw new Error("Murf did not return a request ID.");
      requestId = String(created.requestId);
      pendingMurf(requestId);
    }
    for (let i = 0; i < 150; i++) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      message("cloneStatus", "Waiting for Murf to create the voice · check " + (i + 1) + " of 150…");
      const result = await (await call("/api/murf/status", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId })
      })).json();
      if (result.status === "COMPLETED" && result.voiceId) {
        el("murfId").value = result.voiceId;
        persistBackup();
        pendingMurf("");
        message("cloneStatus", "Backup voice is ready.", "good");
        return;
      }
      if (result.status === "FAILED") {
        pendingMurf("");
        throw new Error(describeMurfAttempt(result));
      }
    }
    throw new Error("Murf is still processing. Check your Murf dashboard for the voice ID.");
  } catch (e) { message("cloneStatus", e.message, "error"); }
  finally { button.disabled = false; }
};
el("stop").onclick = () => { stopRequested = true; message("status", "Stopping after the current section…"); };
el("generate").onclick = async () => {
  if (running) return;
  const parts = [];
  let timer;
  try {
    connection();
    const script = el("script").value.trim();
    if (!script) throw new Error("Paste your narration script first.");
    if (!el("consent").checked) throw new Error("Confirm that this is your voice and you agree to processing.");
    const backup = el("enableBackup").checked;
    const murfId = el("murfId").value.trim();
    if (backup && !/^cln_[A-Za-z0-9_-]+$/.test(murfId)) throw new Error("Set up a Murf backup voice or turn backup off.");
    if (!voiceBlob && !activeVoiceId && !backup) throw new Error("Upload a valid voice recording first.");
    const chunks = splitScript(script);
    running = true; stopRequested = false;
    el("generate").disabled = true; el("stop").disabled = false;
    el("log").replaceChildren();
    el("output").hidden = true; el("download").hidden = true;
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    progress(0, chunks.length);
    el("progress").classList.add("busy");
    const started = Date.now();
    let current = 1;
    timer = setInterval(() => {
      if (!stopRequested) message("status", "Generating section " + current + " of " + chunks.length + " · " + Math.floor((Date.now() - started) / 1000) + "s elapsed…");
    }, 1000);
    log("Preparing " + chunks.length + " section(s).");
    let fishVoiceId = "", fishCreateStatus = -1, backupOnly = false;
    if (!activeVoiceId && backup && cooling("fish")) {
      backupOnly = true;
      fishCreateStatus = ({ clone_denied: 403, payment_limit: 402, rate_limit: 429, unavailable: 503 })[readRouting().cooldowns.fish.reason] ?? 503;
      log("Fish is in a retry pause. Using the saved Murf voice.");
    } else if (!voiceBlob && !activeVoiceId && backup) {
      backupOnly = true;
      log("Using the saved Murf voice because no Fish voice is selected.");
    } else {
      try { fishVoiceId = await ensureFishVoice(); }
      catch (e) {
        if (!backup || ![402, 403, 429, 500, 502, 503, 504].includes(e.upstreamStatus)) throw e;
        backupOnly = true; fishCreateStatus = e.upstreamStatus;
        log("Fish voice creation failed (HTTP " + fishCreateStatus + "). Switching to Murf.");
      }
    }
    if (backupOnly && cooling("murf")) throw new Error("Murf is in a retry pause. Check the provider dashboard for the next retry time.");
    for (let i = 0; i < chunks.length; i++) {
      if (stopRequested) break;
      current = i + 1;
      message("status", "Generating section " + (i + 1) + " of " + chunks.length + "…");
      const form = new FormData();
      if (fishVoiceId) form.append("fishVoiceId", fishVoiceId);
      form.append("text", chunks[i]);
      form.append("consent", "true");
      form.append("allowFallback", String(backup));
      if (cooling("fish") && (!backup || cooling("murf")))
        throw new Error("Voice services are in a retry pause. Open the provider dashboard for the next retry time.");
      if (backup) {
        form.append("murfVoiceId", murfId);
        if (backupOnly) {
          form.append("backupOnly", "true");
          form.append("fishCreateStatus", String(fishCreateStatus));
        }
        if (cooling("fish") && !cooling("murf")) form.append("skipFish", "true");
        if (cooling("murf")) form.set("allowFallback", "false");
      }
      const response = await call("/api/generate", { method: "POST", body: form }, i + 1);
      const samples = await decodeMono(await response.arrayBuffer());
      parts.push(samples);
      progress(i + 1, chunks.length);
      log("Section " + (i + 1) + " complete · " + (response.headers.get("X-Voice-Provider") || "voice service"));
    }
    publish(parts);
    message("status", stopRequested ? "Stopped. Completed sections are available below." : "Narration is ready to play and download.", stopRequested ? "" : "good");
  } catch (e) {
    if (parts.length) publish(parts);
    message("status", e.message + (parts.length ? " Completed sections are available below." : ""), "error");
    log("Generation stopped: " + e.message);
  }
  finally {
    clearInterval(timer); el("progress").classList.remove("busy");
    running = false; el("generate").disabled = false; el("stop").disabled = true;
  }
};
