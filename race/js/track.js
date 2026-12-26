// Track geometry: centreline of the Silverstone GP layout sampled every metre,
// plus fast "where am I on the lap" queries used by physics, AI and HUD.
//
// World axes: +X east, +Y up, +Z south. Yaw 0 looks along +Z, positive yaw turns left.
// (s, n): distance along the lap in metres, lateral offset with left positive.

const wrap = (i, n) => ((i % n) + n) % n;

// periodic Catmull-Rom on uniform samples
function resample(src, count) {
  const n = src.length, out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = (i * n) / count, k = Math.floor(u), t = u - k;
    const a = src[wrap(k - 1, n)], b = src[k % n], c = src[(k + 1) % n], d = src[(k + 2) % n];
    out[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  return out;
}

export class Track {
  constructor(data) {
    this.data = data;
    this.length = data.length;
    const N = (this.N = Math.round(data.length)); // one sample per metre
    this.x = resample(data.x, N);
    this.z = resample(data.z, N);
    this.y = resample(data.y, N);
    this.wl = resample(data.wl, N);
    this.wr = resample(data.wr, N);
    this.rl = resample(data.rl, N);
    this.bank = resample(data.bank, N);
    this.f1 = resample(data.f1, N);
    this.tx = new Float32Array(N); this.tz = new Float32Array(N);
    this.k = new Float32Array(N); this.grade = new Float32Array(N);
    this.yaw = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = wrap(i - 1, N), b = (i + 1) % N;
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz);
      this.tx[i] = dx / l; this.tz[i] = dz / l;
      this.grade[i] = (this.y[b] - this.y[a]) / l;
      this.yaw[i] = Math.atan2(dx, dz);
    }
    for (let i = 0; i < N; i++) {
      const a = wrap(i - 2, N), b = (i + 2) % N;
      let d = this.yaw[b] - this.yaw[a];
      if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
      this.k[i] = d / 4; // left turn positive
    }
    this.startLine = data.startLine;
    this.sectors = data.sectors;
    this.corners = data.corners;
    this.minX = Math.min(...this.x); this.maxX = Math.max(...this.x);
    this.minZ = Math.min(...this.z); this.maxZ = Math.max(...this.z);
  }

  wrapS(s) { const L = this.length; return s >= L ? s - L * Math.floor(s / L) : s < 0 ? s + L * Math.ceil(-s / L) : s; }

  // linear lookup of any per-metre array
  at(arr, s) {
    s = this.wrapS(s);
    const i = Math.floor(s) % this.N, j = (i + 1) % this.N, t = s - Math.floor(s);
    return arr[i] + (arr[j] - arr[i]) * t;
  }

  // world position of (s, n); writes {x, y, z, yaw}
  point(s, n, out) {
    s = this.wrapS(s);
    const i = Math.floor(s) % this.N, j = (i + 1) % this.N, t = s - Math.floor(s);
    const tx = this.tx[i] + (this.tx[j] - this.tx[i]) * t, tz = this.tz[i] + (this.tz[j] - this.tz[i]) * t;
    out.x = this.x[i] + (this.x[j] - this.x[i]) * t + tz * n;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * t - tx * n;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * t + n * (this.bank[i] + (this.bank[j] - this.bank[i]) * t);
    out.yaw = Math.atan2(tx, tz);
    return out;
  }

  // project a world point. hint = previous s (or -1 for a full search)
  locate(px, pz, hint, out) {
    const { x, z, N } = this;
    let i;
    if (hint < 0) {
      let best = 1e18; i = 0;
      for (let k = 0; k < N; k += 6) { const d = (x[k] - px) ** 2 + (z[k] - pz) ** 2; if (d < best) { best = d; i = k; } }
    } else i = Math.floor(hint) % N;
    // walk downhill
    let d = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
    for (let step = 8; step >= 1; step >>= 1) {
      for (let guard = 0; guard < 60; guard++) {
        const f = (i + step) % N, b = wrap(i - step, N);
        const df = (x[f] - px) ** 2 + (z[f] - pz) ** 2, db = (x[b] - px) ** 2 + (z[b] - pz) ** 2;
        if (df < d && df <= db) { d = df; i = f; } else if (db < d) { d = db; i = b; } else break;
      }
    }
    const t = (px - x[i]) * this.tx[i] + (pz - z[i]) * this.tz[i];
    const s = this.wrapS(i + t);
    const a = Math.floor(s) % N, b = (a + 1) % N, u = s - Math.floor(s);
    const cx = x[a] + (x[b] - x[a]) * u, cz = z[a] + (z[b] - z[a]) * u;
    const tx = this.tx[a] + (this.tx[b] - this.tx[a]) * u, tz = this.tz[a] + (this.tz[b] - this.tz[a]) * u;
    out.s = s;
    out.n = (px - cx) * tz - (pz - cz) * tx;
    out.i = a;
    out.tx = tx; out.tz = tz;
    out.dist = Math.hypot(px - cx, pz - cz);
    return out;
  }

  // signed shortest difference a - b along the lap
  delta(a, b) { const L = this.length; let d = (a - b) % L; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; return d; }
}
