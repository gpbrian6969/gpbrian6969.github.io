// Ground description shared by physics and scenery: what is under a wheel and how high it is.
import { Track } from './track.js';

export const SURF = { ROAD: 0, KERB: 1, RUNOFF: 2, GRASS: 3, GRAVEL: 4 };

//                     road  kerb  runoff grass gravel
export const GRIP   = [1.00, 0.95, 0.96, 0.46, 0.54];
export const DRAGF  = [0.000, 0.000, 0.004, 0.055, 0.42]; // rolling resistance as a share of wheel load
// the same for a player who drives with the easy controls: running wide costs time, not the race
export const GRIP_E = [1.00, 1.00, 1.00, 0.78, 0.78];
export const DRAG_E = [0.000, 0.000, 0.004, 0.040, 0.14];
export const WETS   = [1.00, 0.88, 0.97, 0.80, 0.88]; // what a soaked surface keeps of its grip, on top of what the tyre itself loses
export const ROUGH  = [0.0000, 0.000, 0.0006, 0.010, 0.013]; // random bump amplitude in metres

export class Ground {
  constructor(track, world) {
    this.track = track;
    this.world = world || null; // {kerbs, zones, raster}
    this.loc = { s: 0, n: 0, i: 0, tx: 0, tz: 0, dist: 0 };
  }

  // kerb profile height for a point `e` metres outside the painted edge
  static kerbHeight(e, width, s, sausage) {
    if (e <= 0 || e >= width + 0.35) return 0;
    const u = e / width;
    let h = u < 1 ? 0.052 * u * (1.35 - 0.35 * u) : 0.052 * (1 - (e - width) / 0.35);
    if (u < 1) h += 0.007 * Math.sin(s * 7.85) * Math.min(1, u * 4); // ribs every 0.8 m
    return h;
  }

  sample(s, n, out) {
    const T = this.track, i = Math.floor(T.wrapS(s)) % T.N, W = this.world;
    const wl = T.wl[i], wr = T.wr[i];
    let type = SURF.ROAD, h = T.at(T.y, s);
    const bank = T.bank[i];
    const e = n > 0 ? n - wl : -n - wr;
    if (e <= 0) { out.type = SURF.ROAD; out.h = h + n * bank; out.edge = e; return out; }
    const side = n > 0 ? 0 : 1;
    h += (n > 0 ? wl : -wr) * bank;
    const kw = W ? W.kerbWidth(side, i) : (Math.abs(T.k[i]) > 0.003 ? 1.4 : 0);
    if (kw > 0 && e < kw) { type = SURF.KERB; h += Ground.kerbHeight(e, kw, s); }
    else type = W ? W.zone(side, i, e) : SURF.GRASS;
    if (W) h += W.vergeDrop(side, i, e);
    out.type = type; out.h = h; out.edge = e;
    return out;
  }
}
