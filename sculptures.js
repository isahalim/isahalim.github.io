import * as THREE from './vendor/three.module.js';

import { sandstone, gritShader, mineralShader, sandstoneNoise, erode, subdivideLattice } from './weathering.js?v=24';

// GLSL port of OmniDynamics' heroFractalSpherePosition. Use the very same
// displacement for the glass, its embedded photograph, and grain emitters.
const deformation = /* glsl */ `
  uniform float time;
  vec3 waveAt(vec3 p, float t) {
    vec3 d = normalize(p);
    vec3 stretch = 1. + sin(t * vec3(.73,.61,.67) + vec3(0.,2.1,4.2)) * vec3(.06,.07,.06);
    float wobble =
      sin(dot(d,vec3(.811,.324,.486)) * 3.4 + t * .85) * .045 +
      sin(dot(d,vec3(-.365,.913,.183)) * 4.7 - t * .72) * .028 +
      sin(dot(d,vec3(.214,-.456,.864)) * 6.1 + t * .48) * .018 +
      sin(dot(d,vec3(.702,.117,-.702)) * 8.8 - t * 1.15) * .012 +
      sin(dot(d,vec3(-.577,-.577,.577)) * 13.2 + t * 1.7) * .007;
    return p * stretch * (1. + wobble);
  }
  vec3 wave(vec3 p) { return waveAt(p,time); }
  // OmniDynamics whole-mesh morph preserves the ordering along each ray.
  vec3 radialMorph(vec3 sphere, vec3 shape, float amount) {
    float r0 = max(length(sphere),.0001), r1 = max(length(shape),.0001);
    return normalize(mix(sphere/r0,shape/r1,amount))*exp(mix(log(r0),log(r1),amount));
  }
`;

// The supplied UW block W traced in the reference's 670 × 458 coordinates.
// The black margin keeps the outer serifs beveled when sampling mip levels.
function blockW() {
  const canvas=document.createElement('canvas');
  canvas.width=734;
  canvas.height=522;
  const ctx=canvas.getContext('2d');
  ctx.translate(32,32);
  ctx.fillStyle='#fff';
  ctx.fill(new Path2D('M0 3 H240 V86 H176 L239 329 L326 3 H408 L487 326 L551 86 H492 V3 H670 V86 H620 L523 455 H394 L335 224 L274 455 H144 L52 86 H0 Z'));
  return new THREE.CanvasTexture(canvas);
}

// Both the mesh and its short shadow rays sample the same height masks.
const terrain = /* glsl */ `
  uniform float globe, longitude, progress, cap;
  uniform sampler2D monogram;
  uniform sampler2D land;
  varying vec3 localLight, eyePosition, stone;
  ${gritShader}
  vec3 sun() { return normalize(vec3(.84, .63, .35)); }
  float continent(vec3 p, float lod) {
    vec2 uv = vec2(atan(p.x,p.z)/6.2831853 + .5 + longitude,
                   asin(clamp(p.y,-1.,1.))/3.14159265+.5);
    return textureLod(land,uv,lod).r;
  }
  float emblem(vec3 p,float lod) {
    // Project along the local forward axis so the W wraps the front only.
    vec2 uv=.5+(p.xy+vec2(0.,.072))*490./vec2(734.,522.);
    return p.z>0. ? textureLod(monogram,uv,lod).r : 0.;
  }
  float elevation(vec3 p) {
    float h=1.;
    if(globe>0.) h+=globe*(.054*continent(p,2.4)-.02);
    if(cap>0.) h+=cap*.079*emblem(p,3.55);
    return h;
  }
`;

const surfaceVertex = deformation + terrain + /* glsl */ `
  varying vec3 local, N, lens;
  varying float occlusion;
  uniform float transition;
  #ifdef ACCESSORY
    uniform mat4 toCore, fromCore;
    uniform float form;
  #endif
  #ifdef TESSERACT
    attribute float ao, shell;
    uniform float unfold;
  #endif
  vec3 body(vec3 p) {
    vec3 q = wave(p);
    q *= 1.+transition*.055*sin(p.y*2.7+progress*3.14159265);
    q.x += transition*.035*(p.y*p.y-.35);
    return q;
  }
  void main() {
    localLight = normalize(sun()*normalMatrix);
    local = stone = position;
    vec3 p = position;
    vec3 n = normal;
    occlusion = 1.;
    #ifdef ORB
      p = body(position);
      vec3 axis = abs(n.y) > .85 ? vec3(1,0,0) : vec3(0,1,0);
      vec3 u = normalize(cross(axis,n));
      vec3 v = cross(n,u);
      vec3 a = normalize(position+u*.012), b = normalize(position+v*.012);
      vec3 pu = body(a), pv = body(b);
      // Carry the erosion and mineral deposits with the moving land.
      float spin = (longitude+.18)*6.2831853;
      stone.xz = mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*position.xz;
      if (globe>0. || cap>0.) {
        p *= elevation(position);
        pu *= elevation(a);
        pv *= elevation(b);
      }
      n = normalize(cross(pu-p,pv-p));
      p *= 1. + .024*(grit(stone,12.).r-.5) + .017*(grit(stone,42.).g-.5);
    #endif
    #ifdef TESSERACT
      // Move along each radial line to keep the inner lattice inside.
      float layer = shell-1.;
      float angle = sin(time*.55+layer*.71)*.41*layer*unfold;
      mat2 spin = mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
      p.xz = spin*p.xz;
      p.xy = spin*p.xy;
      p *= 1.-.062*layer;
      p = radialMorph(wave(normalize(position))*(1./1.29),mix(p,wave(p),.13),unfold);
      n = mix(normalize(position), normal, unfold);
      n.xz = spin*n.xz;
      n.xy = spin*n.xy;
      occlusion = mix(1., ao*(1.-.11*layer), unfold);
    #endif
    #ifdef ACCESSORY
      // Work in the core's coordinate system so every piece begins buried
      // in its actual moving surface, including the offset mortarboard.
      vec3 q = (toCore*vec4(position,1.)).xyz;
      vec3 seed = wave(normalize(q))*.73;
      vec3 formed = radialMorph(seed,q,form);
      p = (fromCore*vec4(formed,1.)).xyz;
      vec3 seedNormal = normalize(mat3(fromCore)*normalize(q));
      n = normalize(mix(seedNormal,normal,form));
    #endif
    lens = p;
    N = normalMatrix*n;
    eyePosition = (modelViewMatrix*vec4(p,1.)).xyz;
    gl_Position = projectionMatrix * vec4(eyePosition,1.);
  }
`;

const surfaceFragment = terrain + /* glsl */ `
  varying vec3 local, N, lens;
  varying float occlusion;
  uniform vec3 pigment;
  uniform float time, glass;
  uniform sampler2D photo;

  ${mineralShader}
  float beam(float d, float width) {
    return exp(-abs(d)/width);
  }

  // A refracted portrait, deep blue at grazing angles. Reflect a studio
  // softbox, the sky ribbons and two thin edge lights off the moving normal.
  vec3 crystal(vec3 n) {
    float z = max(n.z,0.);
    vec2 uv = .5 + mix(lens.xy,local.xy,.72) * (.434 + .063*(1.-z))
        + (.022+.048*(1.-z)) * (n.xy-local.xy);
    uv = clamp(uv,.01,.99);
    float sideFalloff = smoothstep(.14,.40,abs(uv.x-.50));
    vec3 portrait = texture2D(photo,uv,sideFalloff*2.1).rgb;
    float luma = dot(portrait, vec3(.25,.65,.1));
    portrait = mix(portrait, vec3(luma), .32) * vec3(.99,1.09,1.19);
    portrait = (portrait-.39)*1.13+.39;
    portrait = mix(portrait,portrait*vec3(.31,.62,.82),sideFalloff);
    vec3 midnight = vec3(.015,.07,.125);
    vec3 cyan = vec3(.39,.94,1.);
    vec3 blue = vec3(.28,.59,1.);
    vec3 r = reflect(vec3(0,0,-1),n);
    vec3 c = mix(midnight, portrait, smoothstep(.32,.86,z));
    float a = r.y-.28*r.x+.09*sin(5.*r.x+time*.28);
    float arc = r.x-.27*r.y;
    // Thin chromatic streaks sit beneath the outer, near-white rim.
    c += (.52*beam(a-.44,.16) + .28*beam(arc-.19,.09)) * cyan * smoothstep(.1,.9,-r.z);
    c += (.33*beam(z-.35,.060) + .85*beam(z-.115,.019)) * mix(blue,cyan,.5+.5*n.y);
    c += .31*beam(z-.22,.045)*vec3(.65,.41,.86);
    c += .21*beam(z-.15,.17)*cyan;
    c += .83*beam(z,.075);
    float caustic = z-.46+.07*sin(4.*r.x+2.*r.y+time*.51);
    c += (.27*beam(caustic,.025)+.35*beam(caustic-.053,.01))*cyan;
    c += .14*beam(caustic+.11,.015)*vec3(.95,.72,.52);
    c += .07*pow(max(0.,r.y),3.);
    float side = smoothstep(.2,.95,-r.x);
    c += side*(.43*beam(a-.78,.04) + .40*beam(a-.88,.18)) * cyan;
    c += (1.-smoothstep(.045,.075,abs(a-.74))) * smoothstep(.25,.87,-r.x) * .44;
    c += (1.-smoothstep(.08,.21,abs(arc-.92))) * smoothstep(-.3,.7,r.y) * cyan * .65;
    c += vec3(.9,1.,1.) * pow(max(0.,dot(r,normalize(vec3(-.76,.60,-.22)))),64.) * 1.7;
    c += vec3(.8,.97,1.) * pow(max(0.,dot(r,normalize(vec3(.6,-.74,.1)))),38.) * .48;
    return c;
  }

  void main() {
    vec3 n = normalize(N);
    vec3 tint = pigment;
    // Warp the fracture field at three scales. Sparse patches of the
    // boundary between competing noise channels form branching fissures.
    vec4 patchNoise = grit(stone,3.7);
    vec4 lumps = grit(stone,13.);
    vec4 pebbles = grit(stone,39.);
    vec4 gritFine = grit(stone,104.);
    vec3 warped = stone + .095*(lumps.xyz-.5) + .047*(pebbles.xyz-.5)
                        + .019*(gritFine.xyz-.5);
    vec3 cells = grit(warped,3.2).xyz;
    float high = max(cells.x,max(cells.y,cells.z));
    float second = max(min(cells.x,cells.y),min(max(cells.x,cells.y),cells.z));
    float gap = high-second;
    float exposure = smoothstep(.48,.69,patchNoise.g+.22*(lumps.w-.5));
    float width = max(.009,.46*fwidth(gap));
    float seam = exposure*(1.-smoothstep(.0,.026+width,gap)) * min(1.,.028/width);
    float pits = smoothstep(.62,.86,pebbles.w+.36*(gritFine.y-.5));
    float cavity = .60*seam + .26*pits;
    #ifdef ORB
      cavity *= 1.-.63*globe;
    #endif
    float relief = .024*(patchNoise.r-.5) + .013*(lumps.x-.5) +
                   .005*(pebbles.g-.5) + .0016*(gritFine.b-.5) - .011*cavity;
    // Surface gradient in view space. Tilt the normal toward exposed grains
    // and catch light on the lips of the pits independently of face angle.
    vec3 dx = dFdx(eyePosition), dy = dFdy(eyePosition);
    vec3 a = cross(dy,n), b = cross(n,dx);
    vec3 grad = (a*dFdx(relief)+b*dFdy(relief))/max(.000001,abs(dot(dx,a)));
    #ifdef ORB
      float reliefScale = mix(.69,.44,globe);
    #else
      float reliefScale = 1.14;
    #endif
    vec3 smoothN = n;
    n = normalize(n - reliefScale*grad/(1.+length(grad)*.75));
    float grain = minerals(stone,lumps,pebbles,gritFine,tint);
    float shadow = 1.-cavity;
    float raisedFace = 0.;
    #ifdef ORB
      if (globe > 0.) {
        vec3 p = normalize(local);
        float height = continent(p,1.65);
        // Trace towards the tree, fading the shadow as it moves away
        // from the raised shoreline. Land and sea share one pigment.
        float nearCliff = continent(normalize(p+localLight*.023),2.);
        float farCliff = continent(normalize(p+localLight*.059),3.);
        float rimShade = continent(p,4.2);
        float shelter = max(nearCliff,.73*farCliff);
        shadow *= 1.-globe*(1.-height)*(.19+.48*shelter+.22*rimShade);
      }
      if (cap>0.) {
        vec3 p=normalize(local);
        float face=emblem(p,3.);
        raisedFace=cap*face;
        float nearEdge=emblem(normalize(p+localLight*.035),3.7);
        float farEdge=emblem(normalize(p+localLight*.099),4.7);
        float contact=emblem(p,5.);
        shadow*=1.-cap*(1.-face)*min(.87,.59*nearEdge+.26*farEdge+.4*contact);
      }
      tint *= 1. - cap * smoothstep(.57,.85,local.y)*.65;
    #endif

    // The tree illuminates the right shoulder, with warm bounce from below.
    vec3 light = sun();
    float lit = dot(n,light);
    float rim = 1.-max(n.z,0.);
    float diffuse = smoothstep(-.38,1.,lit);
    float facing = smoothstep(-.12,.88,lit);
    float glint = smoothstep(.981,1.,hash(floor(stone*421.)));
    float reflected = pow(max(0.,dot(n,normalize(light+vec3(0.,0.,1.)))),19.);
    vec3 color = tint * (.091 + .79*diffuse) * (.75+.50*grain);
    color += vec3(.60,.84,1.) * (reflected*.12 + .45*rim*rim*facing);
    color += vec3(.99,.84,.59)*pow(rim,4.)*.065;
    // The raised face picks up warm bounce from the dune, especially
    // under the shaded side of the cap.
    color += tint*.074*raisedFace*(1.-diffuse)*(.75+.5*grain);
    color *= mix(.24,1.,occlusion)*shadow;
    color += glint*vec3(.92,.86,.75)*(.15+.48*diffuse);
    #ifdef ORB
      if (glass > 0.) {
        // Sand accumulates over the crown, shoulders and base. A grain-scale
        // breakup below the larger deposits leaves gaps into the glass.
        float edge = .043*sin(18.*local.x+3.*local.y+time*.71)
                   + .024*sin(45.*local.x-2.*local.z-time*.48);
        float top = local.y - .54 + .42*local.x*local.x + edge;
        float base = -local.y - .61 + edge*.8;
        float side = abs(local.x+.06) - .72 + .065*sin(9.*local.y+time*.5);
        float coverage = max(max(top,base),side);
        float deposit = smoothstep(-.08,.04,coverage + .35*(grain-.5));
        vec3 through = crystal(smoothN)*(.49+.51*smoothstep(-.48,.44,dot(smoothN,light)));
        color = mix(color,through,glass*(1.-deposit));
      }
    #endif
    #ifndef ORB
      // Preserve mineral variation on broad faces under the overhead light.
      color *= .90;
    #endif
    float backLight = max(0.,dot(n,normalize(vec3(.80,.53,-.16))));
    color += vec3(.12,.50,.90)*backLight*backLight*(.70+.07*cos(time*1.86));
    color += vec3(.13,.064,.034)*max(0.,-n.y);
    // Roll off the highlights without flattening the shadow side.
    vec3 peak = max(color-.77,0.);
    color = min(color,vec3(.77)) + .23*(1.-exp(-peak/.23));
    gl_FragColor = vec4(color,1.);
  }
`;

// HGP2 geometry baked from dark_tesseract.glb by OmniDynamics.
async function loadTesseract() {
  const response = await fetch(new URL('./assets/sculpture/tesseract.mesh', import.meta.url));
  if (!response.ok) throw new Error('Could not load tesseract');
  const buffer = await response.arrayBuffer();
  const [, count, indexCount, stride] = new Uint32Array(buffer, 0, 4);
  const bounds = new Float32Array(buffer, 16, 6);
  const packed = new DataView(buffer);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const ao = new Float32Array(count);
  const shell = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const offset = 40 + i * stride;
    for (let axis = 0; axis < 3; axis++) {
      const at = offset + axis * 2;
      position[3*i + axis] = THREE.MathUtils.lerp(bounds[axis], bounds[axis + 3], packed.getUint16(at, true) / 65535);
      normal[3*i + axis] = packed.getInt16(at + 8, true) / 32767;
    }
    ao[i] = packed.getUint16(offset + 6, true) / 65535;
    shell[i] = Math.round(packed.getInt16(offset+14,true)/512) % 32;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
  geo.setAttribute('shell', new THREE.BufferAttribute(shell,1));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, 40 + stride * count, indexCount), 1));
  return erode(subdivideLattice(geo),.0055);
}

// Choose a point beneath a real face, weighting by area rather than triangle
// count. Thin bevels should shed fewer grains than the broad faces.
function emitter(mesh, kind, random) {
  if (kind === 'ORB') {
    return out => {
      const angle = random()*2*Math.PI;
      const z = random()*1.38-.40;
      const radius = Math.sqrt(1-z*z);
      return out.set(radius*Math.cos(angle),radius*Math.sin(angle),z);
    };
  }
  const {index,attributes:{position,normal,shell}} = mesh.geometry;
  const vertex = i => index ? index.getX(i) : i;
  const faces = [], area = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const face = new THREE.Triangle(a,b,c);
  function read(i) {
    a.fromBufferAttribute(position,vertex(i));
    b.fromBufferAttribute(position,vertex(i+1));
    c.fromBufferAttribute(position,vertex(i+2));
  }
  let total = 0;
  for (let i=0; i<(index || position).count; i+=3) {
    // The outermost shell is the only one with no independent spin.
    if (shell && shell.getX(vertex(i)) !== 1) continue;
    read(i);
    total += face.getArea();
    faces.push(i);
    area.push(total);
  }
  const n = new THREE.Vector3(), reference = new THREE.Vector3();
  return out => {
    let lo=0, hi=faces.length-1;
    const choice = random()*total;
    while (lo < hi) {
      const mid = (lo+hi)>>1;
      if (choice < area[mid]) hi=mid;
      else lo=mid+1;
    }
    const i = faces[lo];
    read(i);
    face.getNormal(n);
    if (n.dot(reference.fromBufferAttribute(normal,vertex(i))) < 0) n.negate();
    const u = .07+.90*Math.sqrt(random()), v = .045+.91*random();
    return out.copy(a).multiplyScalar(1-u)
      .addScaledVector(b,u*(1-v)).addScaledVector(c,u*v)
      .addScaledVector(n,kind==='TESSERACT' ? -.006 : -.009);
  };
}

function sand(mesh, uniforms, kind, count) {
  let state = 1679+count;
  const random = () => (state = state*16807 % 2147483647) / 2147483647;
  const origin = emitter(mesh,kind,random);
  const sources = new Float32Array(count*3);
  const seeds = new Float32Array(count*4);
  const p = new THREE.Vector3();
  // Mix loose grains with packets sharing an origin, phase and velocity.
  // The small spread in release times stretches a clump into a falling trail.
  const outlets = Array.from({length: 48}, () => origin(new THREE.Vector3()));
  for (let i=0; i<count;) {
    const clump = random() < .082;
    const size = clump ? 22+Math.floor(random()*62) : 1;
    if (random() < .53) p.copy(outlets[Math.floor(random()*outlets.length)]);
    else origin(p);
    const phase = random(), rate = .72+random()*.25;
    const drift = (random()-.5)*.22;
    for (let j=0; j<size && i<count; j++,i++) {
      p.toArray(sources,i*3);
      seeds[4*i] = phase + random()*.045;
      seeds[4*i+1] = rate;
      seeds[4*i+2] = drift + (random()-.5)*(clump ? .066 : .24);
      seeds[4*i+3] = random();
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(sources,3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds,4));

  // A 1.5 second transform history outlasts the slowest packet. After release,
  // gravity is in view space and the turning object no longer steers the fall.
  const poses = Array.from({length: 17}, () => new THREE.Matrix4());
  const material = new THREE.ShaderMaterial({
    uniforms: {...uniforms, poses: {value: poses}, phase: {value: 0}},
    transparent: true,
    depthWrite: false,
    defines: {[kind]: 1},
    vertexShader: deformation + /* glsl */ `
      attribute vec4 seed;
      uniform float pointScale, unfold, phase, globe, cap, wind;
      uniform mat4 poses[17];
      varying vec4 color;
      varying vec2 facet;
      void main() {
        // Independent mineral, diameter and drag for each grain. Cohorts
        // share a release point, but separate gradually as they slide.
        vec3 traits = fract(seed.w*vec3(173.39,317.51,557.37));
        float radius = .88+1.32*traits.x+.96*pow(traits.x,12.);
        float age = fract(time*seed.y+seed.x);
        float elapsed = age/seed.y;
        float birth = time-elapsed;
        float past = elapsed*10.-phase;
        float sampleIndex = past<0. ? elapsed*10./max(phase,.0001) : past+1.;
        int i = int(sampleIndex);
        float f = fract(sampleIndex);
        mat4 atBirth = poses[i]*(1.-f) + poses[i+1]*f;
        vec3 source = position;
        float opacity = 1.;
        #ifdef ORB
          source = waveAt(position,birth)*.945;
          opacity = 1.-unfold;
        #endif
        #ifdef TESSERACT
          source = radialMorph(waveAt(normalize(position),birth)*(1./1.29),
                       mix(position,waveAt(position,birth),.13),unfold);
          opacity = unfold;
        #endif
        #ifdef RING
          opacity = smoothstep(.74,.99,globe);
        #endif
        #ifdef HAT
          opacity = smoothstep(.74,.99,cap);
        #endif
        vec4 p = atBirth * vec4(source,1.);
        // Retire packets emitted while their source was still morphing in.
        opacity *= smoothstep(.13,.65,length(atBirth[0].xyz));
        float key = clamp(.58+.43*p.x+.27*p.y,0.,1.);
        // Flow shifts across the object, then opens up everywhere. Sample at
        // birth so a quiet interval never makes airborne grains blink out.
        float center = .83*sin(1.15*birth+.54*sin(.81*birth));
        float surge = smoothstep(.74,.99,cos(1.09*birth+.6));
        float patchFlow = exp(-14.*(p.x-center)*(p.x-center));
        float pulse = smoothstep(-.22,.86,sin(birth*5.7+position.x*17.+position.z*11.));
        float flow = .12 + (.42+.85*pulse)*max(.64*surge,patchFlow) + .18*pulse;
        float slide = elapsed*(.14+.14*traits.z);
        float drop = slide+elapsed*elapsed*2.30;
        #ifdef ORB
          // Follow the actual deformed surface around the upper hemisphere.
          // Start buried, emerge gradually, then peel off at the equator.
          vec3 axis = normalize(vec3(atBirth[0].y, atBirth[1].y, atBirth[2].y));
          float start = dot(position,axis);
          if (start > 0.) {
            // Friction resists sliding, then falls away after release.
            float drag = .34*traits.z;
            float onSurface = min(drop,start/(1.-drag));
            drop -= drag*onSurface;
            float h = max(0.,start-drop);
            vec3 tangent = normalize(position-axis*start);
            vec3 direction = tangent*sqrt(max(0.,1.-h*h)) + axis*h;
            float depth = mix(.945,1.012,smoothstep(.0,.23,drop));
            source = waveAt(direction,birth)*depth;
            p = atBirth*vec4(source,1.);
            drop = max(0.,drop-start);
          }
          float outer = smoothstep(.23,.74,abs(p.x));
          opacity *= mix(.26,1.,mix(outer,1.,smoothstep(.05,.52,-p.y)));
        #endif
        p.y -= drop;
        p.z += elapsed*(seed.w-.5)*.11;
        p.x += elapsed*(seed.z + (seed.w-.5)*.048 + .015*sin(birth*3.+position.y));
        // The breeze accelerates light particles farther downwind.
        float breeze = .24+.09*sin(1.2*birth)+.054*sin(3.*birth+p.y);
        p.x += wind*drop*breeze*(.63-.33*traits.x);
        gl_Position = projectionMatrix*p;
        float fade = (1.-smoothstep(.77,1.,-gl_Position.y))*(1.-smoothstep(.76,1.,age));
        float visibility = opacity*fade*smoothstep(0.,.065,elapsed);
        gl_PointSize = max(1.,pointScale*radius*(1.+.21*smoothstep(.36,1.,flow)));
        vec3 mineral = mix(vec3(.48,.31,.18),vec3(1.09,.91,.64),traits.y);
        float turn = 6.28*seed.w + elapsed*(4.+9.*traits.z);
        facet = vec2(cos(turn),sin(turn));
        float quartz = smoothstep(.83,.97,traits.y)*smoothstep(.90,1.,facet.x);
        mineral += vec3(.46,.62,.75)*quartz + vec3(.08,.15,.23)*key*key;
        color = vec4(mineral*(.65+.56*key),visibility*min(1.,flow)*(.72+.28*traits.x));
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 color;
      varying vec2 facet;
      void main() {
        vec2 uv = gl_PointCoord-.5;
        float r = length(uv + .26*dot(uv,facet)*facet);
        float edge = smoothstep(.19,.52,r);
        gl_FragColor = vec4(color.rgb*(1.-.29*(uv.x+uv.y)),color.a*(1.-edge));
      }
    `
  });
  const points = new THREE.Points(geo,material);
  let previousTick;
  const previousPose = new THREE.Matrix4();
  points.onBeforeRender = (_,scene,camera) => {
    const tick = uniforms.time.value*10;
    const frame = Math.floor(tick);
    const pose = poses[0].multiplyMatrices(camera.matrixWorldInverse,points.matrixWorld);
    if (!tick || previousTick === undefined || tick < previousTick || tick-previousTick > 1) {
      for (const matrix of poses) matrix.copy(pose);
    } else if (frame > Math.floor(previousTick)) {
      // Interpolate to the tick boundary instead of snapping to the latest
      // frame. Reuse the oldest matrix, keeping the hot path allocation-free.
      const oldest = poses[poses.length-1];
      for (let i=poses.length-1; i>1; i--) poses[i] = poses[i-1];
      poses[1] = oldest;
      const f = (frame-previousTick)/(tick-previousTick);
      for (let j=0; j<16; j++) {
        oldest.elements[j] = THREE.MathUtils.lerp(previousPose.elements[j],pose.elements[j],f);
      }
    }
    previousPose.copy(pose);
    previousTick = tick;
    material.uniforms.phase.value = tick-frame;
  };
  return points;
}

// A short history of releases lets each sheet of sand keep travelling after
// the turn stops or reverses. The points themselves live in world space.
function spinSpray(uniforms, axis) {
  const samples = 36, frequency = 40, count = samples*660;
  const history = Array.from({length:samples}, () => new THREE.Vector4(-1,0,0,0));
  const positions = new Float32Array(count*3);
  let state = 8207;
  for (let i=0; i<positions.length; i++) {
    state = Math.imul(state,1664525)+1013904223;
    positions[i] = (state >>> 0)/4294967296;
  }
  const horizontal = new THREE.Vector3(axis.y,-axis.x,0).normalize();
  const tangent = new THREE.Vector3().crossVectors(axis,horizontal);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms: {
      time:uniforms.time, pointScale:uniforms.pointScale,
      releases:{value:history}, radial:{value:horizontal}, tangent:{value:tangent},
      axis:{value:axis}
    },
    vertexShader: /* glsl */ `
      uniform float time, pointScale;
      uniform vec3 radial, tangent, axis;
      uniform vec4 releases[${samples}];
      varying vec4 color;
      void main() {
        vec4 packet = releases[gl_VertexID % ${samples}];
        float t = time-packet.x-position.y/${frequency}.;
        gl_Position = vec4(2.,2.,2.,1.);
        gl_PointSize = 1.;
        if (t<0. || t>.86 || packet.z==0.) return;
        vec3 grain = fract(position.zxy*vec3(735.2,86.45,422.4));
        // Folds of loose material around the equator produce separate fans.
        float theta = position.x*6.2831853;
        float fan = .5+.5*cos(5.*theta+1.8*sin(3.*theta));
        float strength = abs(packet.z);
        float distance = (.91+position.z*.99)*t*(.84+.45*strength);
        float radius = packet.w+distance;
        // Angular velocity decreases as a grain moves away from the axis.
        float angle = theta+packet.y+sign(packet.z)*t*(4.2+.65*grain.y)/(1.+distance/packet.w);
        vec3 ray = cos(angle)*radial+sin(angle)*tangent;
        vec3 p = ray*radius + axis*((grain.x-.5)*(.09+.52*t) + .052*sin(3.*theta));
        p.y += .027*sin(packet.x*1.17)+t*(grain.z*.35-.10)-1.55*t*t;
        p.x -= t*t*(.20+.08*sin(packet.x*2.2)+.15*grain.y);
        float edge = max(abs(p.x),abs(p.y));
        float life = smoothstep(.015,.10,t)*(1.-smoothstep(.38,.86,t))
                     *(1.-smoothstep(1.71,2.03,edge));
        vec3 mineral = mix(vec3(.35,.18,.065),vec3(1.14,.93,.62),position.z);
        float key = smoothstep(-.48,1.,ray.x+.55*ray.y);
        mineral += vec3(.17,.35,.58)*key*grain.z;
        float opacity = (.22+.75*fan*fan)*(.35+.65*grain.y);
        color = vec4(mineral,life*opacity*strength);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize = max(1.,pointScale*(1.15+2.1*grain.y));
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 color;
      void main() {
        float r = length(gl_PointCoord-.5);
        gl_FragColor = vec4(color.rgb,color.a*(1.-smoothstep(.18,.51,r)));
      }
    `
  });
  const points = new THREE.Points(geometry,material);
  points.frustumCulled = false;
  let lastTime, lastAngle, lastRadius, activeUntil = 0;
  function advance(now,angle,radius) {
    const dt = now-lastTime;
    if (dt>0 && dt<=.2) {
      const speed = THREE.MathUtils.clamp((angle-lastAngle)/(dt*6),-1,1);
      for (let step=Math.floor(lastTime*frequency)+1; step<=now*frequency; step++) {
        const birth = step/frequency;
        const f = (birth-lastTime)/dt;
        history[step%samples].set(birth, THREE.MathUtils.lerp(lastAngle,angle,f),
          speed, THREE.MathUtils.lerp(lastRadius,radius,f));
        if (speed!==0) activeUntil = birth+.89;
      }
    } else {
      for (const v of history) v.set(-1,0,0,0);
      activeUntil = 0;
    }
    lastTime=now;
    lastAngle=angle;
    lastRadius=radius;
    points.visible = now<activeUntil;
  }
  return {points,advance};
}

// The NSF silhouette is a single continuous casting. The concave outer
// scallops and rounded inner windows share a 16-fold polar construction.
function sunburst(material) {
  const path = new THREE.Shape();
  const pitch = Math.PI/8;
  const polar = (i, radius, tangent) => {
    const angle = i*pitch;
    return [radius*Math.cos(angle)-tangent*Math.sin(angle),
            radius*Math.sin(angle)+tangent*Math.cos(angle)];
  };
  path.moveTo(...polar(0,1,-.019));
  for (let i=0; i<16; i++) {
    path.lineTo(...polar(i,1,.019));
    path.bezierCurveTo(...polar(i,.778,.019), ...polar(i+1,.778,-.019),
                       ...polar(i+1,1,-.019));
  }
  path.closePath();
  // The web ends well inside the smallest deformed globe radius. Windows
  // extend beneath its equator so the sphere itself closes their inner ends.
  const bore = new THREE.Path();
  bore.absarc(0,0,.385,0,2*Math.PI,true);
  path.holes.push(bore);
  for (let i=0; i<16; i++) {
    const slot = new THREE.Path();
    slot.moveTo(...polar(i,.48,.048));
    slot.lineTo(...polar(i,.67,.057));
    slot.bezierCurveTo(...polar(i,.775,.057), ...polar(i,.807,.058),
                       ...polar(i+.5,.805,0));
    slot.bezierCurveTo(...polar(i+1,.807,-.058), ...polar(i+1,.775,-.057),
                       ...polar(i+1,.67,-.057));
    slot.lineTo(...polar(i+1,.48,-.048));
    slot.closePath();
    path.holes.push(slot);
  }
  const casting = new THREE.ExtrudeGeometry(path, {
    depth:.067, bevelThickness:.009, bevelSize:.007, bevelSegments:3, curveSegments:14
  });
  casting.translate(0,0,-.0335);
  return new THREE.Mesh(erode(casting,.0034), material);
}

function mortarboard(sandstone) {
  const group = new THREE.Group();
  const top = new THREE.Mesh(erode(new THREE.BoxGeometry(1.58,.09,1.58,56,3,56),.0075), sandstone);
  top.rotation.y = Math.PI/4;
  top.position.y = .34;
  const crown = new THREE.Mesh(erode(new THREE.CylinderGeometry(.62,.73,.39,100,12),.006),sandstone);
  crown.position.y = .135;
  const stud = new THREE.Mesh(new THREE.SphereGeometry(.055),sandstone);
  stud.position.y = .38;
  const cord = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0,.39,0),new THREE.Vector3(.53,.395,.27),
    new THREE.Vector3(.82,.38,.33),new THREE.Vector3(.89,.28,.39),
    new THREE.Vector3(.98,-.18,.46)
  ]);
  const tassel = new THREE.Mesh(erode(new THREE.CylinderGeometry(.033,.075,.28,22,9),.003),sandstone);
  tassel.position.set(.98,-.31,.46);
  group.add(top,crown,stud,tassel,new THREE.Mesh(new THREE.TubeGeometry(cord,38,.022,10),sandstone));
  group.position.set(-.12,.73,0);
  group.rotation.set(.37,-.15,.18);
  return group;
}

export async function createSculpture(canvas, portraitURL) {
  const renderer = new THREE.WebGLRenderer({canvas, alpha:true, antialias:true});
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-2.05,2.05,2.05,-2.05,.1,20);
  camera.position.z = 5;
  const loader = new THREE.TextureLoader();
  const [photo, land, geo] = await Promise.all([
    loader.loadAsync(portraitURL),
    loader.loadAsync(new URL('./assets/sculpture/land.png',import.meta.url).href),
    loadTesseract()
  ]);
  land.wrapS = THREE.RepeatWrapping;
  const uniforms = {
    time:{value:0}, progress:{value:0}, photo:{value:photo}, land:{value:land}, monogram:{value:blockW()},
    globe:{value:0}, glass:{value:1}, cap:{value:0}, unfold:{value:0}, transition:{value:0},
    weather:{value:sandstoneNoise()}, longitude:{value:0}, pointScale:{value:1}, wind:{value:-1}
  };
  function material(rgb, defines={}) {
    return new THREE.ShaderMaterial({
      uniforms: {...uniforms,pigment:{value:rgb}},
      defines, vertexShader:surfaceVertex, fragmentShader:surfaceFragment
    });
  }
  const sphere = new THREE.SphereGeometry(1,144,90);
  const relief = new THREE.SphereGeometry(1,336,192);
  const orb = new THREE.Mesh(sphere,material(sandstone,{ORB:1}));
  const cube = new THREE.Mesh(geo,material(sandstone,{TESSERACT:1}));
  const sandMaterial = material(sandstone,{ACCESSORY:1});
  const ring = sunburst(sandMaterial);
  const hat = mortarboard(sandMaterial);
  const group = new THREE.Group();
  orb.add(sand(orb,uniforms,'ORB',44000));
  cube.add(sand(cube,uniforms,'TESSERACT',49500));
  ring.add(sand(ring,uniforms,'RING',11500));
  const board = hat.children[0];
  board.add(sand(board,uniforms,'HAT',11000));
  const forming = [];
  for (const mesh of [ring,...hat.children.filter(child=>child.isMesh)]) {
    const m = sandMaterial.clone();
    m.uniforms = {...uniforms,pigment:{value:sandstone},form:{value:0},
      toCore:{value:new THREE.Matrix4()},fromCore:{value:new THREE.Matrix4()}};
    mesh.material = m;
    forming.push(mesh);
  }
  group.add(orb,cube,ring,hat);
  const turnAxis = new THREE.Vector3(-.26,.89,.38).normalize();
  const turn = new THREE.Quaternion();
  const spray = spinSpray(uniforms,turnAxis);
  scene.add(group,spray.points);
  const smooth = THREE.MathUtils.smoothstep;
  let lastRender = 0;
  const core = new THREE.Matrix4(), inverseCore = new THREE.Matrix4();

  return {
    resize(width,height,dpr) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(width,height,false);
      // At phone sizes many points land on the same pixel. Draw a subset of
      // the shuffled packets rather than shading invisible overlapping grains.
      const coverage = Math.min(1,Math.max(.57,height*dpr/900));
      group.traverse(child => {
        if (child.isPoints) {
          const geometry = child.geometry;
          geometry.setDrawRange(0,Math.round(geometry.attributes.position.count*coverage));
        }
      });
      uniforms.pointScale.value = Math.max(.65, height*dpr/920);
    },
    render(time,progress,x=0,y=0,cue) {
      uniforms.wind.value = cue?.breeze ?? -1;
      const globe = 1.-smooth(Math.abs(progress-1),.03,.79);
      const cap = 1.-smooth(Math.abs(progress-2),.02,.79);
      const unfold = smooth(progress,3.14,3.91);
      uniforms.transition.value = Math.pow(Math.sin(Math.PI*(progress%1)),2.);
      uniforms.time.value = time;
      uniforms.progress.value = progress;
      uniforms.glass.value = 1.-smooth(progress,.07,.78);
      uniforms.globe.value = globe;
      uniforms.cap.value = cap;
      uniforms.unfold.value = unfold;
      // Keep the final material orientation as the globe morphs away.
      if (time === 0 || lastRender === 0) uniforms.longitude.value = -.18;
      uniforms.longitude.value += .019*(time-lastRender)*globe;
      lastRender = time;
      group.position.y = .027*Math.sin(time*1.17)-cap*.10;
      group.rotation.set(y*.09,x*.15,0);
      // One full turn per crossing. Integer stages always recover the
      // resting orientation, even after a fast reversal or skipped stage.
      const fraction = progress%1;
      const angle = (Math.floor(progress)+smooth(fraction,0,1))*2*Math.PI;
      group.quaternion.multiply(turn.setFromAxisAngle(turnAxis,angle));
      spray.advance(time,angle,.79-.14*globe-.11*cap-.19*unfold);
      orb.geometry = globe>0 || cap>0 ? relief : sphere;
      orb.scale.setScalar((1.-.195*globe-.16*cap)*(1.-smooth(unfold,.07,.73)));
      orb.visible = unfold < .73;
      orb.rotation.y = (1.-uniforms.glass.value)*(.36-.24*cap)*Math.sin(.46*time);
      cube.visible = unfold > 0.;
      cube.scale.setScalar(1.29);
      cube.rotation.set(.46+.21*Math.sin(time*.38),.71+time*.29,-.16+.2*Math.cos(time*.41));
      ring.visible = globe > 0.;
      ring.scale.setScalar(1.20);
      ring.rotation.set(.15*Math.sin(time*.47),.17*Math.cos(time*.59),time*.059);
      hat.visible = cap > 0.;
      hat.scale.setScalar(.9);
      hat.position.y = .59+.04*Math.sin(time*.61+2.1);
      hat.rotation.y = -.15+.12*Math.sin(.71*time);
      group.updateMatrixWorld(true);
      // Use a full-size core frame throughout the cube handoff.
      core.copy(orb.matrixWorld);
      if (unfold > 0.) core.copy(group.matrixWorld);
      inverseCore.copy(core).invert();
      for (const mesh of forming) {
        const u = mesh.material.uniforms;
        u.form.value = mesh === ring ? globe : cap;
        u.toCore.value.multiplyMatrices(inverseCore,mesh.matrixWorld);
        u.fromCore.value.copy(u.toCore.value).invert();
      }
      renderer.render(scene,camera);
    }
  };
}
