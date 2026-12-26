// Sharp sun shadow around the player's car (cars only; everything static is baked).
import * as THREE from '../../lib/three.module.min.js';
import { U, SUN_DIR } from './light.js';
export class CarShadow {
  constructor(renderer, size = 1280, half = 17) {
    this.r = renderer; this.size = size; this.half = half;
    // only the depth is wanted: the colour part is as thin as it can be, and 16 bits are 2 mm here
    this.rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true, format: THREE.RedFormat, generateMipmaps: false }); const d = this.rt.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedShortType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
    this.cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 120); this.scene = new THREE.Scene(); this.c = new THREE.Vector3(); this.q = new THREE.Matrix4();
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.setRenderTarget(null); U.uShadow.value = d; U.uShadowOn.value = 0; U.uShadowPx.value = 1 / size;
  }
  // centre on a point; snapped to texels so that edges do not crawl. keep: use the last picture once more, moved along with the car
  renderScene(center, group, keep) {
    if (keep && this.at && center.distanceToSquared(this.at) < 16) { U.uShadowM.value.copy(this.M).multiply(this.q.makeTranslation(this.at.x - center.x, this.at.y - center.y, this.at.z - center.z)); return; }
    const cam = this.cam, s = this.half * 2 / this.size; cam.position.copy(SUN_DIR).multiplyScalar(60); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const c = this.c.copy(center).applyMatrix4(this.q.copy(cam.matrixWorld).invert()); c.x = Math.round(c.x / s) * s; c.y = Math.round(c.y / s) * s; c.applyMatrix4(cam.matrixWorld); cam.position.copy(c).addScaledVector(SUN_DIR, 60); cam.updateMatrixWorld();
    if (group.parent !== this.scene) this.scene.add(group); this.r.setRenderTarget(this.rt); this.r.clear(true, true, false); this.r.render(this.scene, cam);
    (this.M || (this.M = new THREE.Matrix4())).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); U.uShadowM.value.copy(this.M); (this.at || (this.at = new THREE.Vector3())).copy(center); U.uShadowOn.value = 1;
  }
}
