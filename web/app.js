import { loadSample, saveSample, clearSample } from "./sample-store.js";
import { splitScript, wavFromSamples, decodeMono, joinSamples } from "./audio.js";
import { readBackup, saveBackup, readRouting, cooling, recordRoute } from "./routing.js";
const el = id => document.getElementById(id);
const backupSettings = readBackup();
el("murfId").value = backupSettings.id || "";
el("enableBackup").checked = /^cln_[A-Za-z0-9_-]+$/.test(backupSettings.id || "");
saveBackup(backupSettings.id || "", el("enableBackup").checked);
const persistBackup = () => saveBackup(el("murfId").value.trim(), el("enableBackup").checked);
el("murfId").oninput = () => { el("enableBackup").checked = /^cln_[A-Za-z0-9_-]+$/.test(el("murfId").value.trim()); persistBackup(); };
el("enableBackup").onchange = persistBackup;
if (location.hash === "#sixtySetup") el("sixtySetup").open = true;
if (location.hash === "#backup") el("backup").open = true;
const sixtyStorage = "voice-studio-sixty-v1";
const SAMUEL_SIXTY_VOICE_ID = "e923c856-0697-4221-b76a-926d611ab77c";
el("sixtyId").value = SAMUEL_SIXTY_VOICE_ID;
el("enableSixty").checked = true;
try {
  localStorage.setItem(sixtyStorage, JSON.stringify({ id: SAMUEL_SIXTY_VOICE_ID, enabled: true }));
} catch {}
el("sixtyStatus").textContent = "Samuel voice is built in. 60dB will be tried automatically when configured.";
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
  if (path === "/api/generate" && response.status !== 202) recordRoute(response, section);
  if (!response.ok) {
    let data = {};
    try { data = await response.json(); } catch {}
    const error = new Error(data.error || "Service returned HTTP " + response.status + ".");
    error.upstreamStatus = data.upstreamStatus;
    throw error;
  }
  return response;
}
let gradiumReady = false, giggyReady = false, replicaReady = false, ttsReady = false;
el("test").onclick = async () => {
  el("test").disabled = true;
  message("connection", "Checking connection…");
  try {
    const data = await (await call("/api/status")).json();
    if (!data.fish) throw new Error("Service connected, but the Fish Audio key is missing.");
    gradiumReady = Boolean(data.gradium);
    giggyReady = Boolean(data.giggy);
    replicaReady = Boolean(data.replicavox);
    ttsReady = Boolean(data.ttsai);
    saveConnection();
    message("connection", "Service connected. Fish key configured. " + (data.sixty ? "60dB configured. " : "60dB not configured. ") + (data.gradium ? "Gradium configured. " : "Gradium not configured. ") + (data.giggy ? "Giggy configured. " : "Giggy not configured. ") + (data.replicavox ? "Replicavox configured. " : "Replicavox not configured. ") + (data.murf ? "Murf configured." : "Murf not configured."), "good");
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
const guidedText = () => el("guidedText").textContent.trim();
async function loadVoice(file, name = "Guided recording") {
  const version = ++voiceVersion;
  voiceBlob = undefined;
  activeVoiceId = "";
  el("guidedMatch").checked = true;
  el("preview").hidden = true;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  if (!file) { message("voiceinfo", "No recording selected."); return; }
  message("voiceinfo", "Reading recording...");
  try {
    const result = await readRecording(file);
    if (version !== voiceVersion) return;
    voiceBlob = result.blob;
    previewUrl = URL.createObjectURL(voiceBlob);
    el("preview").src = previewUrl;
    el("preview").hidden = false;
    message("voiceinfo", name + " ? " + Math.round(result.duration) + " seconds ? Ready", "good");
  } catch (e) { if (version === voiceVersion) message("voiceinfo", e.message, "error"); }
}
el("voice").onchange = () => loadVoice(el("voice").files[0], el("voice").files[0]?.name);
if (activeVoiceId) {
  message("voiceinfo", "Saved Fish voice selected.", "good");
} else {
  const initialVersion = voiceVersion;
  loadSample().then(async blob => {
    if (!blob || voiceVersion !== initialVersion) return;
    await loadVoice(blob, "Saved guided sample");
    if (!voiceBlob || voiceVersion !== initialVersion + 1) return;
    el("guidedMatch").checked = true;
    el("saveSample").checked = true;
    message("sampleStatus", "Saved sample restored from this browser.", "good");
  }).catch(() => {});
}
el("clearSample").onclick = async () => {
  try {
    await clearSample();
    el("saveSample").checked = false;
    message("sampleStatus", "Saved copy removed from this browser. Your current preview remains available.");
  } catch { message("sampleStatus", "Could not remove the saved sample.", "error"); }
};
let recorder, recordingStream, recordTimer;
function stopMicrophone() {
  clearInterval(recordTimer);
  recordingStream?.getTracks().forEach(track => track.stop());
  recordingStream = undefined;
  el("recordVoice").textContent = "Record guided sample";
}
el("recordVoice").onclick = async () => {
  if (recorder?.state === "recording") { recorder.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    message("recordStatus", "Recording is unavailable here. Use a supported browser or upload a recording.", "error"); return;
  }
  el("recordVoice").disabled = true;
  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(recordingStream);
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onerror = () => { stopMicrophone(); message("recordStatus", "Recording failed. Try again.", "error"); };
    recorder.onstop = async () => {
      const type = recorder.mimeType || "audio/webm";
      stopMicrophone();
      message("recordStatus", "Recording stopped.");
      await loadVoice(new Blob(chunks, { type }), "Guided recording");
      if (voiceBlob) message("recordStatus", "Recording ready. Make sure it matches the displayed passage.", "good");
    };
    recorder.start();
    const started = Date.now();
    el("recordVoice").textContent = "Stop recording";
    message("recordStatus", "Recording ? 0s", "good");
    recordTimer = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      message("recordStatus", "Recording ? " + seconds + "s", "good");
      if (seconds >= 60 && recorder.state === "recording") recorder.stop();
    }, 250);
  } catch {
    stopMicrophone();
    message("recordStatus", "Could not access the microphone. Check browser permission or upload a recording.", "error");
  } finally { el("recordVoice").disabled = false; }
};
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
      el("enableBackup").checked = true;
      persistBackup();
      pendingMurf("");
      message("cloneStatus", "Your completed Murf voice was saved.", "good");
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
  el("enableBackup").checked = true;
  persistBackup();
  pendingMurf("");
  el("murfPicker").hidden = true;
  message("cloneStatus", "Murf voice selected and saved.", "good");
};
el("createClone").onclick = async () => {
  const button = el("createClone");
  button.disabled = true;
  try {
    connection();
    if (!voiceBlob && !pendingMurf()) throw new Error("Upload your voice recording first.");
    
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
        el("enableBackup").checked = true;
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
    const sixty = el("enableSixty").checked;
    const sixtyId = el("sixtyId").value.trim();
    if (sixty && !/^[A-Za-z0-9_-]{1,160}$/.test(sixtyId)) throw new Error("Enter your 60dB cloned voice ID or turn its backup off.");
    const backup = /^cln_[A-Za-z0-9_-]+$/.test(el("murfId").value.trim());
    const murfId = el("murfId").value.trim();
    if (!voiceBlob && !activeVoiceId && !backup && !sixty && !gradiumReady && !giggyReady && !replicaReady && !ttsReady) throw new Error("Upload a valid voice recording first.");
    const chunks = splitScript(script, 450);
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
    let fishVoiceId = activeVoiceId, fishCreateStatus = -1, backupOnly = false;
    if (el("saveSample").checked && voiceBlob && el("guidedMatch").checked) {
      try {
        await saveSample(voiceBlob);
        message("sampleStatus", "Sample saved in this browser.", "good");
      } catch { message("sampleStatus", "Could not save the sample on this device.", "error"); }
    }
    if (!fishVoiceId && (backup || sixty || gradiumReady || giggyReady || replicaReady || ttsReady) && cooling("fish")) {
      backupOnly = true;
      fishCreateStatus = ({ clone_denied: 403, access_denied: 403, payment_limit: 402, rate_limit: 429, unavailable: 503 })[readRouting().cooldowns.fish.reason] ?? 503;
      log("Fish is in a retry pause. Trying the configured backup voice.");
    } else if (!voiceBlob && !fishVoiceId && (backup || sixty || gradiumReady || giggyReady || replicaReady || ttsReady)) {
      backupOnly = true;
      log("Trying the configured backup because no Fish sample is selected.");
    } else if (!fishVoiceId) {
      log("Using the guided sample directly with Fish.");
    }
    if (backupOnly && (!sixty || cooling("sixty")) && (!backup || cooling("murf")) && (!gradiumReady || cooling("gradium")) && (!giggyReady || cooling("giggy")) && (!replicaReady || cooling("replicavox")) && (!ttsReady || cooling("ttsai"))) throw new Error("All configured backups are paused. Check the provider dashboard.");
    for (let i = 0; i < chunks.length; i++) {
      if (stopRequested) break;
      current = i + 1;
      message("status", "Generating section " + (i + 1) + " of " + chunks.length + "…");
      const form = new FormData();
      if (fishVoiceId) form.append("fishVoiceId", fishVoiceId);
      else if (!backupOnly && voiceBlob) {
        form.append("audio", voiceBlob, "voice.wav");
        form.append("transcript", guidedText());
      }
      form.append("text", chunks[i]);
      form.append("consent", "true");
      form.append("allowFallback", String(backup));
      form.append("allowGradium", String(!cooling("gradium")));
      form.append("allowGiggy", String(!cooling("giggy")));
      if (cooling("ttsai")) form.append("skipTts", "true");
      form.append("allowReplica", String(!cooling("replicavox")));
      if (cooling("replicavox")) form.append("skipReplica", "true");
      if (cooling("giggy")) form.append("skipGiggy", "true");
      if (cooling("gradium")) form.append("skipGradium", "true");
      form.append("allowSixty", String(sixty && !cooling("sixty")));
      if (sixty) form.append("sixtyVoiceId", sixtyId);
      if (cooling("sixty")) form.append("skipSixty", "true");
      if (backupOnly) {
        form.append("backupOnly", "true");
        form.append("fishCreateStatus", String(fishCreateStatus));
      }
      if (cooling("fish") && (!backup || cooling("murf")) && (!sixty || cooling("sixty")) && (!gradiumReady || cooling("gradium")) && (!giggyReady || cooling("giggy")) && (!replicaReady || cooling("replicavox")) && (!ttsReady || cooling("ttsai")))
        throw new Error("Voice services are in a retry pause. Open the provider dashboard for the next retry time.");
      if (cooling("fish")) form.set("skipFish", "true");
      if (backup) {
        form.append("murfVoiceId", murfId);
        if (backupOnly) {

        }
        if (cooling("fish")) form.append("skipFish", "true");
        if (cooling("murf")) form.set("allowFallback", "false");
      }
      let response = await call("/api/generate", { method: "POST", body: form }, i + 1);
      if (response.status === 202) {
        const routeHeader = response.headers.get("X-Voice-Route");
        const { jobId } = await response.json();
        let completed = false;
        try {
          for (let attempt = 0; attempt < 60; attempt++) {
            message("status", "Waiting for TTS.ai · check " + (attempt + 1) + " of 60…");
            await new Promise(resolve => setTimeout(resolve, 2000));
            response = await call("/api/ttsai/result?uuid=" + encodeURIComponent(jobId));
            if (response.status !== 202) { completed = true; break; }
          }
        } catch { /* continue to the next configured backup */ }
        if (completed) {
          let trace = [];
          try { trace = JSON.parse(decodeURIComponent(routeHeader)); } catch {}
          trace = trace.map(t => t.provider === "ttsai" ? { ...t, outcome: "success", status: 200 } : t);
          const headers = new Headers(response.headers);
          headers.set("X-Voice-Route", encodeURIComponent(JSON.stringify(trace)));
          response = new Response(response.body, { status: 200, headers });
          recordRoute(response, i + 1);
        } else {
          log("TTS.ai did not finish. Trying the next backup.");
          form.set("backupOnly", "true"); form.set("fishCreateStatus", "-1");
          form.set("skipFish", "true"); form.set("skipSixty", "true"); form.set("skipGradium", "true");
          form.set("skipGiggy", "true"); form.set("skipReplica", "true"); form.set("skipTts", "true");
          response = await call("/api/generate", { method: "POST", body: form }, i + 1);
        }
      }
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

if (el("saveTtsVoice")) el("saveTtsVoice").onclick = async () => {
  const button = el("saveTtsVoice");
  button.disabled = true;
  try {
    connection();
    if (!voiceBlob) throw new Error("Choose your own voice recording above first.");
    const samples = await decodeMono(await voiceBlob.arrayBuffer());
    if (samples.length < 24000 * 5) throw new Error("Choose a recording at least 5 seconds long.");
    const clip = wavFromSamples(samples.slice(0, 24000 * 25));
    const form = new FormData();
    form.append("audio", clip, "reference.wav");
    form.append("consent", "true");
    message("ttsStatus", "Sending your voice to TTS.ai…");
    const result = await (await call("/api/ttsai/voice", { method: "POST", body: form })).json();
    message("ttsStatus", "Voice saved. Your voice ID is " + result.id + ". Copy this ID for the next update.", "good");
    button.disabled = true;
    return;
  } catch (e) { message("ttsStatus", e.message, "error"); }
  button.disabled = false;
};
