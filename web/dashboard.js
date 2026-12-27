import { readRouting, readBackup, cooling, describe, resetCooldowns } from "./routing.js";
const el = id => document.getElementById(id);
const names = { fish: "Fish Audio", sixty: "60dB", gradium: "Gradium", giggy: "Giggy", replicavox: "Replicavox", ttsai: "TTS.ai", murf: "Murf" };
let config = null;
function badge(id, text, style) { el(id).textContent = text; el(id).className = "badge " + style; }
function render() {
  const data = readRouting(), backup = readBackup();
  let sixty = {};
  try { sixty = JSON.parse(localStorage.getItem("voice-studio-sixty-v1") || "{}"); } catch {}
  const ready = { fish: Boolean(config?.fish), sixty: Boolean(config?.sixty && sixty.enabled && sixty.id),
    gradium: Boolean(config?.gradium), giggy: Boolean(config?.giggy), replicavox: Boolean(config?.replicavox), ttsai: Boolean(config?.ttsai), murf: Boolean(config?.murf && backup.enabled && /^cln_[A-Za-z0-9_-]+$/.test(backup.id || "")) };
  for (const p of ["fish", "sixty", "gradium", "giggy", "replicavox", "ttsai", "murf"]) {
    const latest = data.events.find(e => e.trace.some(x => x.provider === p && x.outcome !== "cooldown"));
    const item = latest?.trace.find(x => x.provider === p && x.outcome !== "cooldown");
    el(p + "Last").textContent = item ? "Last observed · " + describe(item.outcome) + " · " + new Date(latest.at).toLocaleString() : "No requests observed.";
    if (cooling(p)) {
      badge(p + "Badge", "Retry paused", "warn");
      el(p + "Last").textContent += " · retry after " + new Date(data.cooldowns[p].until).toLocaleTimeString();
    } else badge(p + "Badge", ready[p] ? "Configured" : "Not ready", ready[p] ? "ok" : "warn");
  }
  const next = ["fish", "sixty", "gradium", "giggy", "replicavox", "ttsai", "murf"].filter(p => ready[p] && !cooling(p));
  el("next").textContent = next.length ? next.map(p => names[p]).join(" → ") : "No service ready";
  el("policy").textContent = "Fish is tried first. On eligible limits or temporary failures, 60dB is tried next, then Gradium, Giggy, Replicavox, TTS.ai and Murf when configured. Provider balances are not checked here.";
  el("history").replaceChildren();
  if (!data.events.length) {
    const li = document.createElement("li"); li.textContent = "No routing activity yet."; el("history").append(li);
  }
  for (const event of data.events) {
    const li = document.createElement("li");
    li.textContent = new Date(event.at).toLocaleString() + " · Section " + event.section + " · " +
      event.trace.map(t => (names[t.provider] || t.provider) + " — " + describe(t.outcome)).join(" → ");
    el("history").append(li);
  }
}
async function refresh() {
  el("refresh").disabled = true;
  try {
    const saved = JSON.parse(localStorage.getItem("voice-studio-connection-v1") || "null");
    if (!saved?.endpoint || !saved?.access) throw new Error("Connect in the narration studio first.");
    const response = await fetch(saved.endpoint.replace(/\/$/, "") + "/api/status", { headers: { "X-App-Code": saved.access } });
    if (!response.ok) throw new Error("Connection check failed (HTTP " + response.status + ").");
    config = await response.json();
    el("connectionState").textContent = "Configuration checked at " + new Date().toLocaleTimeString() + ".";
  } catch (e) { config = null; el("connectionState").textContent = e.message; }
  finally { el("refresh").disabled = false; render(); }
}
el("refresh").onclick = refresh;
el("reset").onclick = () => { resetCooldowns(); render(); };
window.addEventListener("storage", render);
setInterval(render, 5000);
refresh();
