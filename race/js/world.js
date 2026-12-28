// World data the simulation needs: zone tables per metre and barrier segments with a grid index.
import { SURF } from './surface.js';
export class World {
  constructor(track, tables, seg) {
    this.track = track; this.T = tables; const n = seg.length / 5; this.n = n; this.seg = seg; // ends of a piece, then what it is: 1 soft (tyres), plus twice (the metre of the lap it stands beside + 1) where two parts of the lap cross
    this.nx = new Float32Array(n); this.nz = new Float32Array(n); this.len = new Float32Array(n); this.soft = new Uint8Array(n); this.own = new Int16Array(n); const o = {}; this.cell = 12; this.grid = new Map();
    for (let i = 0; i < n; i++) {
      const [ax, az, bx, bz] = seg.subarray(i * 5, i * 5 + 4), l = Math.hypot(bx - ax, bz - az) || 1; let x = -(bz - az) / l, z = (bx - ax) / l; const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const kind = Math.round(seg[i * 5 + 4]); this.soft[i] = kind & 1; this.own[i] = (kind >> 1) - 1; track.locate(mx, mz, this.own[i], o); const k = o.i; if ((track.x[k] - mx) * x + (track.z[k] - mz) * z < 0) { x = -x; z = -z; } this.nx[i] = x; this.nz[i] = z; this.len[i] = l;
      const x0 = Math.floor((Math.min(ax, bx) - 1) / this.cell), x1 = Math.floor((Math.max(ax, bx) + 1) / this.cell), z0 = Math.floor((Math.min(az, bz) - 1) / this.cell), z1 = Math.floor((Math.max(az, bz) + 1) / this.cell);
      for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const q = a * 4096 + b; (this.grid.get(q) || this.grid.set(q, []).get(q)).push(i); }
    }
    this.hits = []; this.stamp = new Int32Array(n); this.mark = 0;
  }
  kerbWidth(side, i) { return (side ? this.T.R : this.T.L)[4][i] / 100; }
  zone(side, i, e) { const t = side ? this.T.R : this.T.L; if (e * 100 < t[0][i]) return SURF.RUNOFF; if (e * 100 > t[1][i] && e * 100 < t[2][i]) return SURF.GRAVEL; return SURF.GRASS; }
  vergeDrop(side, i, e) { return -.012 * Math.min(e, 8); }
  barrier(side, i) { return (side ? this.T.R : this.T.L)[3][i] / 100; }
  near(x, z, r, s) { // barrier pieces whose cells touch a disc; none that belong to another part of the lap, which passes above or below
    const h = this.hits; h.length = 0; const m = ++this.mark, c = this.cell; for (let a = Math.floor((x - r) / c); a <= Math.floor((x + r) / c); a++) for (let b = Math.floor((z - r) / c); b <= Math.floor((z + r) / c); b++) { const l = this.grid.get(a * 4096 + b); if (l) for (const i of l) if (this.stamp[i] !== m) { this.stamp[i] = m; if (this.own[i] < 0 || Math.abs(this.track.delta(this.own[i], s)) < 400) h.push(i); } } return h;
  }
}
