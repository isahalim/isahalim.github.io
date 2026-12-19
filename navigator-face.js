import * as THREE from './vendor/three.module.js';

// Each scan line spans the jaw or brow at that height. The samples are
// packed as signed depth and one byte of portrait luminance, eyes at (0,0,0).
export async function loadFace() {
  const response = await fetch(new URL('./assets/sculpture/navigator-face.mesh', import.meta.url));
  if (!response.ok) throw new Error('Navigator portrait unavailable');
  const data = new DataView(await response.arrayBuffer());
  const width = data.getUint16(0, true), height = data.getUint16(2, true);
  const bottom = data.getFloat32(4, true), top = data.getFloat32(8, true);
  const geometry = new THREE.PlaneGeometry(1, top-bottom, width-1, height-1);
  const {position} = geometry.attributes;
  const tone = new THREE.BufferAttribute(new Uint8Array(width*height), 1, true);
  let offset = 12 + height*8;
  for (let row = 0; row < height; row++) {
    const left = data.getFloat32(12 + row*8, true);
    const right = data.getFloat32(16 + row*8, true);
    const y = THREE.MathUtils.lerp(bottom, top, row/(height-1));
    for (let col = 0; col < width; col++, offset += 3) {
      const i = (height-1-row)*width + col;
      const x = THREE.MathUtils.lerp(left, right, col/(width-1));
      position.setXYZ(i, x, y, data.getInt16(offset, true)/32767);
      tone.array[i] = data.getUint8(offset+2);
    }
  }
  geometry.setAttribute('tone', tone);
  geometry.computeVertexNormals();
  return geometry;
}
