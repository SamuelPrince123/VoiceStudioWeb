import { readRouting, readBackup, cooling, describe, resetCooldowns } from "./routing.js";
const el = id => document.getElementById(id);
const name = p => p === "fish" ? "Fish Audio" : "Murf";
const when = t => new Date(t).toLocaleString();
let config = null;
function badge(id, text, style = "") { el(id).textContent = text; el(id).className = "badge " + style; }
function render() {
  const data = readRouting(), backup = readBackup();
  const ready = Boolean(config?.murf && backup.enabled && /^cln_[A-Za-z0-9_-]+$/.test(backup.id || ""));
  for (const p of ["fish", "murf"]) {
    const latest = data.events.find(e => e.trace.some(x => x.provider === p && x.outcome !== "cooldown"));
    const item = latest?.trace.find(x => x.provider === p && x.outcome !== "cooldown");
    const label = p === "fish" ? "fish" : "murf";
    el(label + "Last").textContent = item ? "Last observed · " + describe(item.outcome) + " · " + when(latest.at) : "No requests observed.";
    const until = data.cooldowns[p]?.until || 0;
    if (cooling(p)) {
      badge(label + "Badge", "Retry paused", "warn");
      el(label + "Last").textContent += " · retry after " + new Date(until).toLocaleTimeString();
    } else if (p === "fish") badge("fishBadge", config?.fish ? "Primary configured" : "Not confirmed", config?.fish ? "ok" : "warn");
    else badge("murfBadge", ready ? "Backup configured" : "Not ready", ready ? "ok" : "warn");
  }
  if (!config?.fish) el("next").textContent = "Connect the voice service first";
  else if (cooling("fish") && ready && !cooling("murf")) el("next").textContent = "Murf backup next";
  else if (cooling("fish") && ready && cooling("murf")) el("next").textContent = "Both services are paused for retry";
  else if (cooling("fish")) el("next").textContent = "Fish retry paused · no backup ready";
  else el("next").textContent = ready && !cooling("murf") ? "Fish Audio → Murf if needed" : "Fish Audio · no backup ready";
  el("policy").textContent = "Fish is tried first. On payment, rate-limit or temporary service errors, a configured Murf clone can take over. A short retry pause avoids repeatedly calling a limited service.";
  el("history").replaceChildren();
  if (!data.events.length) {
    const li = document.createElement("li"); li.textContent = "No routing activity yet. Generate a narration to see attempts here."; el("history").append(li);
  }
  for (const event of data.events) {
    const li = document.createElement("li"), title = document.createElement("strong");
    title.textContent = when(event.at) + " · Section " + event.section;
    li.append(title, document.createElement("br"));
    li.append(event.trace.map(t => name(t.provider) + " — " + describe(t.outcome) + (t.status ? " (HTTP " + t.status + ")" : "")).join(" → "));
    el("history").append(li);
  }
}
async function refresh() {
  el("refresh").disabled = true;
  try {
    const saved = JSON.parse(localStorage.getItem("voice-studio-connection-v1") || "null");
    if (!saved?.endpoint || !saved?.access) throw new Error("Connect in the narration studio first.");
    const url = new URL(saved.endpoint);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) throw new Error("Invalid service address.");
    const response = await fetch(url.href.replace(/\/$/, "") + "/api/status", { headers: { "X-App-Code": saved.access } });
    if (!response.ok) throw new Error("Connection check failed (HTTP " + response.status + ").");
    config = await response.json();
    el("connectionState").textContent = "Service configuration checked at " + new Date().toLocaleTimeString() + ". Provider balances are not checked.";
  } catch (e) {
    config = null; el("connectionState").textContent = e.message;
  } finally { el("refresh").disabled = false; render(); }
}
el("refresh").onclick = refresh;
el("reset").onclick = () => { resetCooldowns(); render(); };
window.addEventListener("storage", render);
setInterval(render, 5000);
refresh();
