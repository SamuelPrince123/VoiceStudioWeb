// MessagePack subset for Fish's text, map, array and binary request fields.
const encoder = new TextEncoder();
export function pack(value) {
  const parts = [];
  function header(tag, size, bytes) {
    const data = new Uint8Array(1 + bytes);
    data[0] = tag;
    const view = new DataView(data.buffer);
    if (bytes === 1) view.setUint8(1, size);
    if (bytes === 2) view.setUint16(1, size);
    if (bytes === 4) view.setUint32(1, size);
    parts.push(data);
  }
  function write(item) {
    if (typeof item === "string") {
      const data = encoder.encode(item);
      if (data.length < 32) parts.push(Uint8Array.of(0xa0 | data.length));
      else if (data.length < 256) header(0xd9, data.length, 1);
      else if (data.length < 65536) header(0xda, data.length, 2);
      else header(0xdb, data.length, 4);
      parts.push(data);
    } else if (item instanceof Uint8Array) {
      if (item.length < 256) header(0xc4, item.length, 1);
      else if (item.length < 65536) header(0xc5, item.length, 2);
      else header(0xc6, item.length, 4);
      parts.push(item);
    } else if (Array.isArray(item)) {
      if (item.length < 16) parts.push(Uint8Array.of(0x90 | item.length));
      else header(0xdc, item.length, 2);
      item.forEach(write);
    } else if (item && typeof item === "object") {
      const entries = Object.entries(item);
      if (entries.length < 16) parts.push(Uint8Array.of(0x80 | entries.length));
      else header(0xde, entries.length, 2);
      entries.forEach(([key, val]) => { write(key); write(val); });
    } else throw new Error("Unsupported MessagePack value.");
  }
  write(value);
  return new Blob(parts, { type: "application/msgpack" });
}
