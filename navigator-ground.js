import * as THREE from './vendor/three.module.js';
import { gritShader } from './weathering.js?v=24';
import { hemScale } from './navigator-model.js?v=2';
import { sandGrain, sandHeight, sandLighting } from './sand-relief.js';

const { smoothstep } = THREE.MathUtils;
export const floorY = -2.334;
const depthScale = .17;
export const duneShader = /* glsl */ `
  uniform vec2 dune;
  float duneY(float x) { return ${floorY}+x*(dune.x+dune.y*x); }
`;

// Fit the near crest in the sculpture's orthographic coordinates. Undo
// terrainUV's vertical compression and horizontal crop on narrow screens.
function fitDune(canvas, profiles, curve) {
  if (!profiles) return;
  const ridge = new Uint16Array(profiles, 3*1024*2, 1024);
  const stage = canvas.closest('.stage').getBoundingClientRect();
  const bounds = canvas.getBoundingClientRect();
  const unit = bounds.width/4.10;
  if (!unit || !stage.height) return;
  const mobile = stage.width/stage.height < .8;
  const cx = (bounds.left+bounds.width/2-stage.left)/stage.width;
  const screenY = (bounds.top-stage.top+(2.05-floorY)*unit)/stage.height;
  const v = THREE.MathUtils.clamp((screenY-.43)/.46, 0, 1);
  const scale = .78*stage.height/unit/(mobile ? 1-.07*6*v*(1-v)/.46 : 1);
  function height(x) {
    const u = cx+x*unit/stage.width;
    const sample = (mobile ? .311+.667*u : u)*1024-.5;
    const i = Math.floor(sample);
    return -scale*THREE.MathUtils.lerp(ridge[i],ridge[i+1],sample-i)/65535;
  }
  const span = .68, left = height(-span), right = height(span);
  curve.set((right-left)/(2*span), (left+right-2*height(0))/(2*span*span));
}

// The hem stays planted. Stamp its folds once and update their shading
// only when the slope changes with the viewport.
const width = 352, height = 72, density = 160;
function hemRelief(curve) {
  const depth = new Float32Array(width*height);
  const field = new Float32Array(depth.length);
  const edges = new Float32Array(depth.length);
  const bytes = new Uint8ClampedArray(depth.length*4);
  const texture = new THREE.DataTexture(new Uint8Array(bytes.buffer),width,height);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  let seed = 3511;
  const random = () => (seed=seed*16807%2147483647)/2147483647;
  const grit = sandGrain(random);
  const scale = .65, shade = sandLighting(width,scale);
  const grains = depth.map(() => random()-.5);
  const chips = depth.map((_,i) => grit(i%width*.39/scale,Math.floor(i/width)*.39/scale));
  const clods = depth.map((_,i) => grit(i%width*.11/scale,Math.floor(i/width)*.11/scale));
  const hem = Array.from({length:192}, (_,i) => {
    const a = i*Math.PI/96;
    const r = hemScale(a);
    return { x:.67*r*Math.sin(a), z:.50*r*Math.cos(a), pressure:.77+2.5*(r-1) };
  });
  for (const p of hem) {
    const px = width*.5-.5+density*p.x;
    const py = height*.5-.5+density*depthScale*p.z;
    for (let j=Math.ceil(py-5); j<=py+5; j++) {
      const dy = (j-py)/5;
      for (let k=Math.ceil(px-10); k<=px+10; k++) {
        const dx = (k-px)/10;
        const w = 1-dx*dx-dy*dy;
        if (w<=0) continue;
        const i = j*width+k;
        depth[i] = Math.max(depth[i],p.pressure*w*w);
      }
    }
  }
  function shadePrint() {
    bytes.fill(0);
    for (let i=0; i<depth.length; i++) {
      const d = depth[i];
      if (!d) { field[i]=0; continue; }
      const edge = edges[i] = (d-.42)*11+chips[i]+1.6*clods[i]+.72*grains[i];
      field[i] = smoothstep(d,0,.48)*sandHeight(edge,.64,chips[i],clods[i],grains[i],0,0,false);
    }
    for (let i=0; i<depth.length; i++) {
      if (!depth[i]) continue;
      const slope = -curve.x-2*curve.y*((i%width+.5-width*.5)/density);
      const opacity = .68*smoothstep(depth[i],0,.74);
      shade(bytes,field,i,edges[i],.65*grains[i]+.35*chips[i],slope,.045,false,opacity);
      // Premultiply here to keep the edges soft under bilinear filtering.
      for (let k=0; k<3; k++) bytes[4*i+k] *= bytes[4*i+3]/255;
    }
    texture.needsUpdate = true;
  }
  return {shadePrint,texture};
}

export function createGround(scene,canvas,profiles,uniforms) {
  const curve = new THREE.Vector2(.16,0);
  uniforms.dune = {value:curve};
  const relief = hemRelief(curve);
  const fade = {value:1};
  const plane = new THREE.PlaneGeometry(4.10,1.1);
  plane.translate(0,-2.30,-1.1);
  const ground = new THREE.Mesh(plane,new THREE.ShaderMaterial({
    uniforms: { dune:uniforms.dune, weather:uniforms.weather, tracks:{value:relief.texture},
      fade },
    transparent:true, depthWrite:false,
    vertexShader: /* glsl */ `
      varying vec2 ground;
      void main() {
        ground=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tracks;
      uniform float fade;
      varying vec2 ground;
      ${gritShader}
      ${duneShader}
      void main() {
        vec2 p=vec2(ground.x,ground.y-duneY(ground.x));
        float noise=grit(vec3(ground,0.),9.).r-.5;
        float grain=grit(vec3(ground,0.),112.).a-.5;
        p+=vec2(.008*noise,.01*noise+.008*grain);
        vec4 cut=texture2D(tracks,.5+p/vec2(${width/density},-${height/density}));
        float contact=1.-smoothstep(.90,1.27,length(p/vec2(.67,.085)));
        vec2 penumbra=(p+vec2(.43,.018))/vec2(.88,.139);
        float shadow=.46*contact+.39*exp(-dot(penumbra,penumbra));
        float edge=(1.-smoothstep(1.39,2.,abs(p.x)))*smoothstep(-2.85,-2.69,ground.y);
        float shade=min(.81,shadow)*(1.-cut.a);
        float weight=shade+cut.a;
        vec3 color=(vec3(.08,.039,.025)*shade+cut.rgb)/max(.001,weight);
        gl_FragColor=vec4(color,weight*fade*edge);
      }`
  }));
  ground.renderOrder = -1;
  scene.add(ground);
  function update(opacity) {
    ground.visible = opacity > 0;
    fade.value = opacity;
  }
  function resize() {
    fitDune(canvas,profiles,curve);
    relief.shadePrint();
  }
  return {update,resize};
}
