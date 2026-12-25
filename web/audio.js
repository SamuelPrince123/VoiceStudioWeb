export function splitScript(text, limit = 700) {
  const chunks = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const head = rest.slice(0, limit + 1);
    const endings = [...head.matchAll(/[.!?。！？](?:\s|$)/g)];
    let cut = endings.length ? endings[endings.length - 1].index + 1 : 0;
    if (cut < limit * 0.4) cut = head.lastIndexOf(" ");
    if (cut < 1) cut = limit;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export function wavFromSamples(samples, rate = 24000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const word = (offset, str) => { for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i)); };
  word(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true);
  word(8, "WAVE"); word(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, "data"); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, x < 0 ? x * 32768 : x * 32767, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export async function decodeMono(bytes, rate = 24000) {
  const context = new AudioContext();
  let decoded;
  try { decoded = await context.decodeAudioData(bytes.slice(0)); }
  finally { await context.close(); }
  const frames = Math.max(1, Math.ceil(decoded.duration * rate));
  const offline = new OfflineAudioContext(1, frames, rate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0).slice();
}

export function joinSamples(parts, rate = 24000) {
  const gap = Math.floor(rate * 0.15);
  const result = new Float32Array(parts.reduce((n, p) => n + p.length, 0) + Math.max(0, parts.length - 1) * gap);
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length + gap; }
  return result;
}
