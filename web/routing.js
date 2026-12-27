const key = "voice-studio-routing-v1";
const backupKey = "voice-studio-backup-v1";
export function readRouting() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "{}");
    return { events: Array.isArray(saved.events) ? saved.events : [], cooldowns: saved.cooldowns || {} };
  } catch { return { events: [], cooldowns: {} }; }
}
function writeRouting(data) {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
}
export function readBackup() {
  try { return JSON.parse(localStorage.getItem(backupKey) || "{}"); } catch { return {}; }
}
export function saveBackup(id, enabled) {
  try { localStorage.setItem(backupKey, JSON.stringify({ id, enabled })); } catch {}
}
export function cooling(provider) {
  const entry = readRouting().cooldowns[provider];
  return Boolean(entry && entry.until > Date.now());
}
export function recordRoute(response, section) {
  let trace;
  try { trace = JSON.parse(decodeURIComponent(response.headers.get("X-Voice-Route") || "")); }
  catch { return; }
  if (!Array.isArray(trace) || !trace.length) return;
  const data = readRouting();
  const at = Date.now();
  for (const item of trace) {
    if (!["fish", "sixty", "gradium", "giggy", "replicavox", "ttsai", "murf"].includes(item.provider)) continue;
    if (item.outcome === "success") delete data.cooldowns[item.provider];
    if (["payment_limit", "rate_limit", "unavailable", "clone_denied", "access_denied"].includes(item.outcome)) {
      const seconds = Math.max(1, Math.min(300, item.retryAfter || (["payment_limit", "clone_denied"].includes(item.outcome) ? 300 : 15)));
      data.cooldowns[item.provider] = { until: at + seconds * 1000, reason: item.outcome };
    }
  }
  data.events.unshift({ at, section, trace });
  data.events = data.events.slice(0, 40);
  writeRouting(data);
}
export function resetCooldowns() {
  const data = readRouting();
  data.cooldowns = {};
  writeRouting(data);
}
export function describe(outcome) {
  return ({ success: "Succeeded", payment_limit: "Payment or spend limit reported",
    clone_denied: "Fish voice creation denied", access_denied: "Provider denied access", no_voice: "No Fish voice selected",
    rate_limit: "Rate or concurrency limit reported", unavailable: "Temporarily unavailable",
    credentials: "Account access rejected", cooldown: "Skipped during retry pause", error: "Request rejected" })[outcome] || "Unknown";
}
