// Binary data travels as text: bytes are mapped to characters, record fields are stored as streams of differences.
export async function loadData(url, size, onp) {
  const r = await fetch(url); if (!r.ok) throw new Error(url); let text;
  if (r.body?.getReader && onp) { const rd = r.body.getReader(), parts = []; let got = 0; for (; ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onp(Math.min(1, got / size)); } const all = new Uint8Array(got); let o = 0; for (const q of parts) { all.set(q, o); o += q.length; } text = new TextDecoder().decode(all); } else text = await r.text();
  onp?.(1); return decode(JSON.parse(text));
}
export function decode(j) {
  const out = new Uint8Array(j.n), T = new Uint8Array(1024), d = j.d, b = new Uint8Array(d.length); for (let i = 0; i < 256; i++) T[j.k.charCodeAt(i)] = i; for (let i = 0; i < d.length; i++) b[i] = T[d.charCodeAt(i)]; let p = 0;
  for (const [o, n, s] of j.r) {
    if (s === 1) { out.set(b.subarray(p, p + n), o); p += n; continue; } const m = s >> 1, N = n * m;
    for (let c = 0; c < m; c++) { let acc = 0, a = p + c * n, h = a + N, q = o + c * 2; for (let k = 0; k < n; k++, q += s) { const z = b[a + k] | b[h + k] << 8; acc = acc + ((z >>> 1) ^ -(z & 1)) & 65535; out[q] = acc & 255; out[q + 1] = acc >> 8; } } p += 2 * N;
  }
  return out.buffer;
}
