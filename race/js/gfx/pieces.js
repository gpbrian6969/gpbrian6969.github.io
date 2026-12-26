// Many static pieces of one kind in one set of buffers. Those in view are drawn with a single command, which spares a phone
// most of the work of handing hundreds of small orders to its graphics chip.
import * as THREE from '../../lib/three.module.min.js';
const VP = new THREE.Matrix4(), PL = new Float64Array(24);
export class Pieces extends THREE.Mesh {
  // parts: [first index, count, min x, y, z, max x, y, z] of every piece. sort: 1 near ones first, -1 far ones first
  constructor(geometry, material, parts, order, sort = 0) {
    super(geometry, material); const n = parts.length; this.renderOrder = order; this.sort = sort; this.reach = Infinity; this.all = false; this.n = n; this.box = new Float32Array(n * 6); this.from = new Int32Array(n); this.many = new Int32Array(n); this.pick = new Int32Array(n); this.dist = new Float32Array(n);
    parts.forEach((p, i) => { this.from[i] = p[0] * geometry.index.array.BYTES_PER_ELEMENT; this.many[i] = p[1]; this.box.set(p.slice(2), i * 6); }); const u = new THREE.Box3(); parts.forEach(p => { u.expandByPoint(VEC.set(p[2], p[3], p[4])); u.expandByPoint(VEC.set(p[5], p[6], p[7])); }); geometry.boundingBox = u; geometry.boundingSphere = u.getBoundingSphere(new THREE.Sphere());
    // the library draws lists of ranges only for its own class of batches; these are the fields it looks at
    Object.assign(this, { isBatchedMesh: true, colorTexture: null, _colorsTexture: null, _matricesTexture: null, _indirectTexture: null, _multiDrawInstances: null, _multiDrawStarts: new Int32Array(n), _multiDrawCounts: new Int32Array(n), _multiDrawCount: 0 }); this.frustumCulled = false; this.matrixAutoUpdate = false;
  }
  onBeforeRender(r, scene, cam) {
    const B = this.box, D = this.dist, K = this.pick, S = this._multiDrawStarts, C = this._multiDrawCounts; let k = 0;
    if (this.all) for (let i = 0; i < this.n; i++) K[k++] = i;
    else {
      const e = VP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements; for (let a = 0; a < 3; a++) for (let s = 0; s < 2; s++) { const q = (a * 2 + s) * 4, g = s ? -1 : 1; for (let c = 0; c < 4; c++) PL[q + c] = e[c * 4 + 3] + g * e[c * 4 + a]; }
      const x = cam.matrixWorld.elements[12], y = cam.matrixWorld.elements[13], z = cam.matrixWorld.elements[14], R = (Pieces.near < 1 ? Math.min(this.reach, 2400) * Pieces.near : this.reach) ** 2;
      next: for (let i = 0, o = 0; i < this.n; i++, o += 6) {
        for (let q = 0; q < 24; q += 4) { const a = PL[q], b = PL[q + 1], c = PL[q + 2]; if (a * B[a > 0 ? o + 3 : o] + b * B[b > 0 ? o + 4 : o + 1] + c * B[c > 0 ? o + 5 : o + 2] + PL[q + 3] < 0) continue next; }
        const dx = Math.max(B[o] - x, 0, x - B[o + 3]), dy = Math.max(B[o + 1] - y, 0, y - B[o + 4]), dz = Math.max(B[o + 2] - z, 0, z - B[o + 5]), d = dx * dx + dy * dy + dz * dz; if (d > R) continue; D[i] = d; let j = k++; if (this.sort) while (j > 0 && (D[K[j - 1]] - d) * this.sort > 0) { K[j] = K[j - 1]; j--; } K[j] = i;
      }
    }
    for (let j = 0; j < k; j++) { S[j] = this.from[K[j]]; C[j] = this.many[K[j]]; } this._multiDrawCount = k;
  }
}
const VEC = new THREE.Vector3(); Pieces.near = 1; // share of the usual distance up to which pieces are drawn, less for the mirror
// puts pieces that were built one by one, each with its own arrays, into one geometry. sizes: attribute -> numbers per vertex
export function join(list, sizes) {
  let nv = 0, ni = 0; for (const p of list) { nv += p.position.length / 3; ni += p.index.length; } const g = new THREE.BufferGeometry(), out = {}, ix = new Uint32Array(ni), parts = []; for (const k in sizes) out[k] = new Float32Array(nv * sizes[k]); let v = 0, i = 0;
  for (const p of list) { const n = p.position.length / 3, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const k in sizes) out[k].set(p[k], v * sizes[k]); for (let q = 0; q < n * 3; q++) { const c = q % 3, w = p.position[q]; if (w < b[c]) b[c] = w; if (w > b[c + 3]) b[c + 3] = w; } for (let q = 0; q < p.index.length; q++) ix[i + q] = p.index[q] + v; parts.push([i, p.index.length, ...b]); v += n; i += p.index.length; }
  for (const k in sizes) g.setAttribute(k, new THREE.BufferAttribute(out[k], sizes[k])); g.setIndex(new THREE.BufferAttribute(ix, 1)); return { g, parts };
}
// the same for pieces from a circuit's data file: positions are stored there as fractions of the piece's box. Everything else is spread
// to four bytes, because a phone's graphics chip can only read vertex data in steps of four.
export function unpack(bin, list, stride, kind) {
  let nv = 0, ni = 0; for (const c of list) { nv += c.nv; ni += c.ni; } const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), ix = new Uint32Array(ni), parts = [], two = kind !== 'fence' ? new Uint8Array(nv * 4) : null, uv = kind === 'fence' ? new Float32Array(nv * 2) : kind === 'thing' ? new Uint16Array(nv * 2) : null, col = kind === 'thing' ? new Uint8Array(nv * 4) : null; let v = 0, i = 0;
  for (const c of list) {
    const H = new Uint16Array(bin, c.v, c.nv * stride / 2), B = new Uint8Array(bin, c.v, c.nv * stride), S = new Int8Array(bin, c.v, c.nv * stride), F = kind === 'fence' ? new Float32Array(bin, c.v, c.nv * stride / 4) : null, I = new Uint16Array(bin, c.i, c.ni), b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let q = 0; q < c.nv; q++) {
      const h = q * stride / 2, y = q * stride, o = v + q; for (let a = 0; a < 3; a++) { const w = c.lo[a] + H[h + a] * c.sc[a]; P[o * 3 + a] = w; if (w < b[a]) b[a] = w; if (w > b[a + 3]) b[a + 3] = w; N[o * 4 + a] = S[y + 8 + a]; }
      if (two) { two[o * 4] = B[y + 6]; two[o * 4 + 1] = B[y + 7]; } if (F) { uv[o * 2] = F[q * stride / 4 + 3]; uv[o * 2 + 1] = F[q * stride / 4 + 4]; } if (col) { uv[o * 2] = H[h + 6]; uv[o * 2 + 1] = H[h + 7]; col[o * 4] = B[y + 16]; col[o * 4 + 1] = B[y + 17]; col[o * 4 + 2] = B[y + 18]; }
    }
    for (let q = 0; q < c.ni; q++) ix[i + q] = I[q] + v; parts.push([i, c.ni, ...b]); v += c.nv; i += c.ni;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); if (two) g.setAttribute(kind === 'ground' ? 'aK' : 'aL', new THREE.BufferAttribute(two, 4, true)); if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, !!col)); if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); g.setIndex(new THREE.BufferAttribute(ix, 1)); return { g, parts };
}
