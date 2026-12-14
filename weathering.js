import * as THREE from './vendor/three.module.js';

// Sample a repeatable volume in material space. All sides of a corner see
// the same field, including duplicated vertices along UV and normal seams.
export function sandstoneNoise() {
  const size = 48;
  const data = new Uint8Array(size ** 3 * 4);
  let seed = 7301;
  for (let i = 0; i < data.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223;
    data[i] = seed >>> 24;
  }
  const volume = new THREE.Data3DTexture(data, size, size, size);
  volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping;
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.needsUpdate = true;
  return volume;
}

// Split long lattice edges before chipping them. Always bisect the longest
// edge so neighbouring triangles agree on the subdivision at a shared edge.
export function subdivideLattice(geometry) {
  const {position, normal, shell, ao} = geometry.attributes;
  const points = Array.from(position.array);
  const normals = Array.from(normal.array);
  const shells = Array.from(shell.array);
  const shading = Array.from(ao.array);
  const faces = [];
  const midpoints = new Map();
  function lengthSq(a,b) {
    return (points[a*3]-points[b*3])**2 + (points[a*3+1]-points[b*3+1])**2 +
      (points[a*3+2]-points[b*3+2])**2;
  }
  function split(a,b,c) {
    const ab = lengthSq(a,b), bc = lengthSq(b,c), ca = lengthSq(c,a);
    const longest = Math.max(ab,bc,ca);
    if (longest <= (shells[a] === 1 ? .034 : .065)**2) {
      faces.push(a,b,c);
      return;
    }
    if (longest === bc) [a,b,c] = [b,c,a];
    else if (longest === ca) [a,b,c] = [c,a,b];
    const key = Math.min(a,b)*4294967296 + Math.max(a,b);
    let mid = midpoints.get(key);
    if (mid === undefined) {
      mid = shells.length;
      midpoints.set(key,mid);
      for (let i=0; i<3; i++) {
        points.push((points[3*a+i]+points[3*b+i])*.5);
        normals.push((normals[3*a+i]+normals[3*b+i])*.5);
      }
      shells.push(shells[a]);
      shading.push((shading[a]+shading[b])*.5);
    }
    split(a,mid,c);
    split(mid,b,c);
  }
  const indices = geometry.index.array;
  for (let i=0; i<indices.length; i+=3) split(indices[i],indices[i+1],indices[i+2]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals,3));
  geometry.setAttribute('ao', new THREE.Float32BufferAttribute(shading,1));
  geometry.setAttribute('shell', new THREE.Float32BufferAttribute(shells,1));
  geometry.setIndex(faces);
  return geometry;
}

// Roughen the casting before sampling sand origins. Disturb coincident
// positions identically, regardless of which face they belong to.
export function erode(geometry, amount) {
  const {position} = geometry.attributes;
  const random = n => {
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
  };
  for (let i=0; i<position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const key = Math.round(x*5000)*73856093 ^ Math.round(y*5000)*19349663 ^ Math.round(z*5000)*83492791;
    const depth = amount * (random(key) > .90 ? 2.1 : 1);
    position.setXYZ(i, x+depth*random(key+1), y+depth*random(key+2), z+depth*random(key+3));
  }
  return geometry;
}

// Shared by the large sculptures and the miniature in the foreground.
export const sandstone = [1.,.844,.646];
export const gritShader = /* glsl */ `
  uniform highp sampler3D weather;
  vec4 grit(vec3 p, float frequency) {
    return texture(weather, (p*frequency+vec3(18.2,27.5,10.9))/48.);
  }
`;
export const mineralShader = /* glsl */ `
  float hash(vec3 p) {
    p = fract(p * .1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x+p.y)*p.z);
  }
  float minerals(vec3 stone, vec4 lumps, vec4 pebbles, vec4 gritFine, inout vec3 tint) {
    // Sand grains range from cool quartz chips to darker iron-rich specks.
    float detail = hash(floor(stone*421.));
    float medium = hash(floor(stone*215.));
    float coarse = hash(floor(stone*102.));
    float grain = mix(.57*medium+.43*detail,coarse,smoothstep(.42,.78,lumps.b)*.64);
    tint *= mix(vec3(.90,.81,.69),vec3(1.12,1.16,1.22),gritFine.a);
    tint *= 1.+.23*(lumps.b-.5)+.20*(pebbles.r-.5);
    return grain;
  }
`;
