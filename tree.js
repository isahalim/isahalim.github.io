import * as THREE from './vendor/three.module.js';

// Switch to 'B' for the softer, more legible lettering from the comparison.
const AURORA_PRESET = 'D';
const LETTER_SOFTNESS = { B: 0.25, D: 0.75 };

// Each limb is a bundle of tapered ribbons winding around a 3D spline.
// A shared displacement field keeps the forks connected as the tree sways.
function growTree() {
  let seed = 48415;
  const random = () => (seed = Math.imul(16807,seed) >>> 0) / 4294967296;
  const range = (a,b) => a+(b-a)*random();
  const vec = (x,y,z) => new THREE.Vector3(x,y,z);
  const positions = [], ribbons = [], phases = [], indices = [];
  const tau = Math.PI*2;
  const routes = [], emitters = [];
  function bundle(curve,count,radius,length,level,startAt=0,lane=0) {
    const steps = Math.max(12,Math.ceil(length*200));
    const nodes = curve.getPoints(steps);
    const lengths = curve.getLengths(steps);
    const axis = nodes.map((p,i) => {
      const v = nodes[Math.min(i+1,steps)].clone().sub(nodes[Math.max(0,i-1)]).normalize();
      const normal = vec(-v.y,v.x,0).normalize();
      return [normal,v.cross(normal)];
    });
    const roots = level < 0;
    for (let k=0;k<count;k++) {
      const core = k === 0;
      const phase = range(0,tau);
      const curl = range(4,10)*(random()>.5 ? 1 : -1);
      const spiral = range(.18,1.05)*radius;
      const brightness = (core ? .94 : range(.24,.78)) * (level===2 ? .69 : 1);
      const width = core ? radius*.25 : range(.00035,.00123);
      const start = positions.length/3;
      for (let i=0;i<=steps;i++) {
        const t = i/steps;
        const edge = level>0 ? Math.min(1,t*8) : 1;
        const tip = Math.pow(1-t,.74)*(level===0 ? Math.min(1,t*10) : 1);
        const angle = phase + curl*t + .58*Math.sin(9*t+phase);
        const spread = core ? 0 : spiral*edge*tip*(1+.3*Math.sin(16*t+phase));
        const p = nodes[i].clone()
          .addScaledVector(axis[i][0],spread*Math.cos(angle))
          .addScaledVector(axis[i][1],spread*Math.sin(angle));
        const size = width*tip*(roots ? 1.25 : 1);
        for (const side of [-1,1]) {
          positions.push(p.x,p.y,p.z);
          ribbons.push(axis[i][0].x,axis[i][0].y,side,size);
          phases.push(phase,brightness*Math.min(1,tip*4),t,level);
          routes.push(startAt+lengths[i],lane);
        }
        if (i>0) {
          const a = start+2*i;
          indices.push(a-2,a-1,a,a,a-1,a+1);
        }
      }
    }
  }
  function branch(curve,radius,level,lane,startAt=0) {
    const length = curve.getLength();
    bundle(curve,level===0 ? 13 : level===1 ? 5 : 2,radius,length,level,startAt,lane);
    if (level===2) return;
    // Children inherit the distance and clock at the actual fork, even
    // when the spline knots are unevenly spaced.
    const arc = curve.getLengths(200);
    if (level===0 && (lane < 2 || lane >= 10)) {
      const end=curve.getPoint(1);
      emitters.push({end,length,lane});
    }
    const count = level===0 ? 6 : 3;
    for (let i=0;i<count;i++) {
      const t = (level===0 ? .36 : .17) + (i+random()*.75)/count*(level===0 ? .58 : .72);
      const base = curve.getPoint(t), tangent = curve.getTangent(t);
      const side = (i%2===0 ? 1 : -1);
      const normal = vec(-tangent.y,tangent.x,0).normalize();
      const reach = length*range(.24,.46)*(1.-t*.48);
      const direction = tangent.clone().multiplyScalar(.65)
        .addScaledVector(normal,range(.46,.92)*side)
        .add(vec(0,.32,range(-.45,.45))).normalize();
      // Fork tangentially, then bow away from the parent in a gentle S.
      const p1 = base.clone().addScaledVector(tangent,reach*.18)
        .addScaledVector(normal,side*reach*.075);
      const p2 = base.clone().addScaledVector(direction,reach*.53)
        .addScaledVector(normal,side*reach*.07);
      const end = base.clone().addScaledVector(direction,reach);
      const fork = new THREE.CatmullRomCurve3([base,p1,p2,end]);
      const j = Math.floor(t*200);
      const atFork = arc[j]+(arc[j+1]-arc[j])*(t*200-j);
      branch(fork,radius*range(.28,.53)*(1-t*.5),level+1,lane,startAt+atFork);
    }
  }
  // Stagger heights, depth, and reach. Several boughs continue off screen.
  const crown = [
    [-.76,.39,-.15],[-.55,.27,.04],[-.55,.55,-.08],[-.39,.61,.10],
    [-.32,.47,.21],[-.18,.67,-.16],[-.05,.61,.16],[.08,.62,-.13],
    [.24,.57,.08],[.43,.53,-.05],[.48,.32,.14],[.57,.25,-.15]
  ];
  for (const [lane,[x,y,z]] of crown.entries()) {
    const dx = Math.sign(x);
    const h = range(.135,.205);
    const offset = range(-.023,.023);
    const path = [
      vec(offset*3.2,-.002,z*.16),
      vec(offset*.95,.065,z*.06),
      vec(offset*.94-.008,h,z*.09),
      vec(offset+dx*.026,h+.052,z*.18),
      vec(x*.32,h+(y-h)*.40,z*.46),
      vec(x*.54,h+(y-h)*.63+range(-.036,.036),z*.62),
      vec(x*.8,h+(y-h)*.77+range(-.02,.02),z*.87),
      vec(x,y,z)
    ];
    branch(new THREE.CatmullRomCurve3(path),range(.010,.021),0,lane);
  }
  for (let i=0;i<20;i++) {
    const angle = i*tau/20;
    const x = Math.cos(angle)*range(.105,.25), z = Math.sin(angle)*.13;
    const path = [
      vec(-.006,.15,z*.10),vec(x*.10,.062,z*.18),
      vec(x*.29,.023,z*.40),vec(x*.55,.004-z*.055+.006*Math.sin(i*4.),z*.59),
      vec(x,-.004-z*.10,z)
    ];
    bundle(new THREE.CatmullRomCurve3(path),7,range(.007,.014),.30,-1);
  }
  // Satellite strands wrap the trunk in wider helices.
  for (let i=0;i<30;i++) {
    const path = [];
    const phase = random()*tau;
    const end = range(.15,.34);
    const lean = range(.08,.16)*(i%2 ? -1 : 1);
    for (let j=0;j<=10;j++) {
      const y = j*end/10;
      const spread = .026+.043*Math.exp(-y*22)+.02*Math.sin(phase);
      path.push(vec(Math.cos(phase+y*25)*spread+lean*(j/10)**3,
        y,Math.sin(phase+y*25)*spread));
    }
    bundle(new THREE.CatmullRomCurve3(path),2,.0028,.32,0,0,i%12);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('ribbon',new THREE.Float32BufferAttribute(ribbons,4));
  geo.setAttribute('strand',new THREE.Float32BufferAttribute(phases,4));
  geo.setAttribute('route',new THREE.Float32BufferAttribute(routes,2));
  geo.userData.emitters=emitters;
  geo.setIndex(indices);
  return geo;
}

// A sharp leading edge and a longer, dimmer wake. All strands in a fork
// share a clock, with small offsets between individual filaments.
const pulseShader = /* glsl */ `
  float pulseDistance(float distanceAlong,float lane,float offset) {
    float speed=.285+.128*fract(.357*lane+.13);
    float gap=.92+.40*fract(.723*lane+.42);
    float head=time*speed+gap*fract(.618034*lane+.31);
    return mod(head-distanceAlong+offset+gap*.5,gap)-gap*.5;
  }
  float packet(float distanceAlong,float lane,float offset) {
    float lag=pulseDistance(distanceAlong,lane,offset);
    float h=lag/(lag<0. ? .012 : .036);
    return exp(-h*h)+.24*exp(-abs(lag)*17.)*smoothstep(-.028,.006,lag);
  }
`;
// The glow handoff must move with the tip as the canopy sways.
const swayShader = /* glsl */ `
  uniform float spring;
  vec3 sway(vec3 p) {
    float root = smoothstep(-.015,.09,p.y);
    float amplitude = (.0015+.007*root+.009*abs(p.x));
    float a = time*.66;
    float bend = p.y*23.+p.x*11.+p.z*8.;
    float wave = sin(bend+a)+.45*sin(1.9*bend-a*1.4+p.z*10.);
    p.x += amplitude*wave + p.z*pointer.x*.045;
    p.y += root*amplitude*(.78*sin(p.x*29.+p.y*17.-a)+.4*sin(56.*p.x+a+p.z*21.))
         + p.z*pointer.y*.022;
    p.z += root*.015*sin(35.*p.y+time*.7);
    // Keep the root planted. Compress the stem and let its forks rebound.
    float stem = (1.-smoothstep(.16,.40,p.y))*(1.-smoothstep(.04,.23,abs(p.x)));
    p.x *= 1.+.56*spring*stem;
    p.y -= .049*spring*stem*smoothstep(.0,.15,p.y);
    return p;
  }
`;
const vertexShader = /* glsl */ `
  uniform float time, pixel, inflation;
  uniform vec2 origin, scale, pointer, trunkPoint;
  ${swayShader}
  attribute vec4 ribbon, strand;
  attribute vec2 route;
  ${pulseShader}
  varying float side, intensity, depth, distanceOut, energy;
  void main() {
    vec3 p=sway(position);
    // Ripples travel outward along each filament, tapering at its anchor.
    float ripple = sin(strand.z*15.-time*1.45+strand.x);
    float drift = strand.w>1.5 ? .001 : .0024;
    p.xy += ribbon.xy*ripple*drift*smoothstep(0.,.18,strand.z);
    float perspective = 1./(1.-p.z*.84);
    vec2 center = p.xy*perspective;
    // A rounded shoulder trails off gradually along the swaying stem.
    vec2 d=(center-trunkPoint)/vec2(.082,.045);
    float swell=inflation*exp(-dot(d,d));
    // Limit the travel of the wide, loose strands around the roots.
    float spread=position.x*inversesqrt(1.+position.x*position.x*1800.);
    center.x+=swell*(spread*1.08+.14*trunkPoint.x);
    energy = strand.w<0. ? 0. : packet(route.x,route.y,.013*sin(strand.x));
    float width = max(ribbon.w*perspective,pixel*1.2)*(1.+.49*energy+.61*swell);
    center += ribbon.xy*ribbon.z*width;
    gl_Position = vec4((origin+center*scale)*2.-1.,0.,1.);
    side = ribbon.z;
    float light = .78+.22*sin(time*2.6-strand.z*17.+strand.x);
    intensity = light*strand.y*min(1.,ribbon.w/(pixel*.85));
    depth = smoothstep(-.20,.22,p.z);
    distanceOut = length(p.xy);
  }
`;
const fragmentShader = /* glsl */ `
  varying float side, intensity, depth, distanceOut, energy;
  uniform float progress, time;
  void main() {
    float light = exp(-3.0*side*side)*intensity;
    float highlight = exp(-pow(abs((distanceOut-.45+.092*progress)*10.),2.));
    vec3 tint = mix(vec3(.15,.51,1.),vec3(.69,.98,1.),depth);
    light *= (.43+.72*depth)*(1.+highlight*(.38+.25*cos(time*1.86)));
    float flash = energy*light;
    // Alpha stores just the moving light, allowing broader bloom around
    // the heads without making the entire tree pulse.
    float trunk = 1.-smoothstep(.09,.29,distanceOut);
    vec3 base = tint*light*(.91-.62*trunk);
    gl_FragColor = vec4(base+vec3(.94,1.,1.)*flash*(2.85-2.33*trunk),flash*(.75-.67*trunk));
  }
`;
const composite = /* glsl */ `
  uniform sampler2D branches, mist, lettering;
  uniform float time, level, formation, softness;
  uniform vec4 inscription;
  varying vec4 tips[4];
  ${pulseShader}
  uniform vec2 origin, scale;
  varying vec2 vUv;
  float glow(float lod) {
    return textureLod(branches,vUv,lod+level).b;
  }
  float noise(vec2 p) {
    return texture2D(mist,(p+.5)/256.).r;
  }
  float foldX(vec2 p) {
    return p.x+.031*sin(10.*p.y+time*.32)+.012*sin(p.x*19.+time*.26);
  }
  float fringe(float u) {
    return .215+.094*abs(u)+.044*sin(u*9.+time*.33)
      +.018*sin(u*22.-time*.22)+.026*(noise(vec2(u*9.,time*.17))-.5);
  }
  // Both the open sky and the lettering use the same curtain coordinates,
  // pleats and drift. The fine rays sit inside these larger moving bands.
  float rayAt(float wave,float y) {
    return wave*51.+y*5.+time*.34;
  }
  float pleats(float ray,float y) {
    return .58*noise(vec2(ray,time*.17+1.))+
      .31*noise(vec2(ray*3.,y*2.+time*.17))+.11*noise(vec2(ray*11.,time*.21));
  }
  vec3 curtainTint(float lift) {
    return mix(vec3(.05,.93,.58),vec3(.08,.38,.94),smoothstep(.026,.172,lift));
  }
  // Curtain rays stream away from the illuminated crown. They fade out
  // over the dark sky, leaving the finest extremities visible.
  vec3 veils(vec2 p) {
    if (p.y<.10 || abs(p.x)>1.5) return vec3(0.);
    vec2 q = p-vec2(0.,.14);
    float d = length(q);
    float fan = atan(q.x,q.y);
    float a = .44*sin(d*9.+time*.22)+.78*noise(q*3.+time*.04);
    float uv = fan*16.+a;
    float flow = d*5.-time*.27;
    float folds = noise(vec2(uv,flow))*.55+
                  noise(vec2(uv*3.5,flow))*.30+
                  noise(vec2(uv*19.,flow*2.))*.15;
    float arc = p.y-.22-.18*abs(p.x)-.044*sin(p.x*10.+time*.31);
    float light = smoothstep(-.10,.04,arc)*exp(-abs(arc)*6.);
    light *= smoothstep(.05,.31,d)*(1.-smoothstep(.62,1.40,d));
    vec3 rays = mix(vec3(.12,.42,.92),vec3(.12,1.,.76),folds)*
      light*(.10+.88*folds*folds);

    // Two pleated curtains lift from the boughs. Their lower fringes
    // move slowly with the tree, fading from mint into blue overhead.
    float reach = abs(p.x);
    float wave = foldX(p);
    float lift = p.y-fringe(wave);
    float strands = pleats(rayAt(wave,p.y),p.y);
    float edge = exp(-abs(lift)*24.)*.76+exp(-abs(lift-.064)*40.)*.26;
    float curtain = smoothstep(-.038,.014,lift)*(edge+.37*exp(-max(0.,lift)*8.));
    float fade = smoothstep(.11,.41,reach)*(1.-smoothstep(.67,1.37,reach));
    vec3 mint = curtainTint(lift);
    // Overlap the glow with the last section of each branch. Carry that
    // same pulse around the curved fringe as the filament tapers out.
    float afterglow=0.;
    if (reach>.34 && lift>-.115 && lift<.18) {
      int first=wave<0. ? 0 : 2;
      for(int i=0;i<2;i++) {
        vec4 tip=tips[first+i];
        float start=foldX(tip.xy);
        float along=sign(start)*(wave-start);
        if (along<-.10) continue;
        float stepX=(wave-start)/6.;
        float distanceOnFold=0., lastY=fringe(start);
        float tipLift=tip.y-lastY;
        for(int j=1;j<=6;j++) {
          float nextY=fringe(start+stepX*float(j));
          distanceOnFold+=length(vec2(stepX,nextY-lastY));
          lastY=nextY;
        }
        float path=tip.z+sign(along)*distanceOnFold;
        float lag=pulseDistance(path,tip.w,0.);
        float band=(lift-.023)/.047;
        float overlap=smoothstep(-.092,-.008,along);
        float wavefront=exp(-band*band-154.*lag*lag);
        // Spark at the fork, then shed energy along the curved curtain.
        float energy=.15+1.36*exp(-4.4*max(0.,path-tip.z));
        afterglow+=overlap*wavefront*energy;
        // A brief, soft pool of light joins the moving endpoint to the
        // curtain, even when the branch and fringe bend apart.
        float arrival=pulseDistance(tip.z,tip.w,0.);
        float bridge=(lift-clamp(lift,min(.023,tipLift),max(.023,tipLift)))/.033;
        float flash=exp(-bridge*bridge-570.*along*along-370.*arrival*arrival);
        rays+=vec3(.15,.63,.75)*flash*(.23+.37*strands)*fade;
      }
    }
    // Modulate only existing strands so the dark gaps stay dark.
    return rays + mint*curtain*fade*(.15+1.57*strands*strands)*(1.+afterglow);
  }
  // Fold each column of the curtain into a stroke, gathering from the
  // crown outwards. Reversing the same field lets the rays flow back out.
  vec3 gather(vec3 light, vec2 p) {
    vec2 uv=(vUv-inscription.xy)/inscription.zw+.5;
    if (uv.x<-.18 || uv.x>1.18) return light;
    // Use the same moving fringe as the light rays. Convert its height
    // from tree space into mask coordinates so the bend survives scaling.
    float wave=foldX(p);
    float fold=fringe(wave);
    float bend=.84*(fold-.28)*scale.y;
    uv.y-=bend/inscription.w;
    if(uv.y<-.44 || uv.y>1.44) return light;
    float ray=rayAt(wave,p.y);
    float fiber=pleats(ray,p.y);
    float delay=.27*(1.-clamp(uv.x,0.,1.))+.12*fiber;
    float loose=1.-formation;
    float scatter=loose*(.69+.62*delay+.37*fiber);
    float settled=smoothstep(.0,.98,1.-scatter);
    float window=(1.-smoothstep(.34,.65,abs(uv.x-.5)))*
                 (1.-smoothstep(.34,.88,abs(uv.y-.5)));
    float lift=fold-p.y;
    // Follow the existing fringe, then let individual rays drift up and
    // sideways as the fine strokes spread into the broad curtain.
    uv.y-=.01*sin(ray*.29+time*.51);
    uv.y-=scatter*(.125+.12*sin(uv.x*11.+time*.47)+.38*lift)
          +scatter*scatter*.53*(fiber-.32);
    uv.x+=scatter*(.057+.035*sin(9.*uv.y+time));
    // Trace light up each filament from the strokes below. The mask seeds
    // the rays rather than being drawn over the curtain. Their lengths,
    // vertical shimmer and lateral drift keep evolving at full formation.
    float strand=ray*5.3+.22*sin(ray*2.+time*.9);
    float fine=noise(vec2(strand,time*.42));
    float shimmer=noise(vec2(strand*1.75,p.y*19.-time*1.2));
    float beams=smoothstep(.17,.85,.61*fine+.39*shimmer);
    float shine=(.57+.95*fiber)*(.46+1.12*beams);
    // The outer strokes diffuse into the veil first. Vary the softness
    // along the same flowing strands so there is no fixed type edge.
    float fringeFade=smoothstep(.24,.52,abs(uv.x-.5));
    float blur=min(5.5,softness*(1.05+.33*fringeFade)+1.49+.40*fringeFade+
                   .30*(1.-fine)+max(0.,-level)+scatter*4.5);
    float reach=softness*(.047+.056*beams)+.058+.168*beams+.10*scatter;
    vec2 axis=vec2(.31*cos(10.*p.y+time*.32)+.098,1.);
    vec2 trail=axis*reach*vec2(scale.x/scale.y,1.)*inscription.w/inscription.zw;
    uv.y+=.009*(shimmer-.5)+.008*(fine-.5);
    uv.y+=softness*(.035*(shimmer-.5)+.023*(fine-.5));
    vec3 emission = vec3(0.);
    for(int i=0;i<8;i++) {
      float u=float(i)/7.;
      float h=u*u;
      float source=textureLod(lettering,uv-trail*h,blur+2.5*u).a;
      float energy=source*(1.-.45*u)*exp(-1.55*h);
      emission+=curtainTint(-lift*.68+h*.30)*energy;
    }
    emission*=mix(1.,.53,softness)*(1.-.31*softness*fringeFade)*shine*
              (.28+.07*settled)*(1.-.28*fringeFade);
    // Attenuate the broad sky region independently of the glyph mask.
    // Light from letters only adds to it, leaving no dark contour.
    float coverage=window*formation;
    vec3 behind=light*(1.-.24*coverage)/(1.+light*coverage*1.36);
    return behind+emission*coverage*(.55+.45*settled);
  }
  void main() {
    vec2 p = (vUv-origin)/scale;
    if (p.y < -.115) { gl_FragColor = vec4(0.); return; }
    vec3 tree = texture2D(branches,vUv).rgb;
    float near = glow(1.4)*.48 + glow(2.6)*.74 + glow(3.8)*1.45;
    float outer = glow(5.)*1.6+glow(6.4)*2.3;
    float halo = exp(-dot(p*vec2(5.,2.8),p*vec2(5.,2.8)));
    float ground = exp(-dot(p*vec2(6.,35.),p*vec2(6.,35.)));
    float groundMask = smoothstep(-.11,.004,p.y);
    vec3 light = tree*1.7+vec3(.24,.68,1.)*near;
    light += (outer+halo*.63)*vec3(.07,.40,.80)*groundMask;
    light += vec3(.58,.88,1.)*ground*1.3;
    float moving=textureLod(branches,vUv,2.7+level).a*3.5+
                 textureLod(branches,vUv,4.6+level).a*4.8;
    light += vec3(.46,.89,1.)*moving + veils(p);
    if (formation>0.) light=gather(light,p);
    vec3 color = 1.-exp(-light);
    gl_FragColor = vec4(color, max(color.b,max(color.r,color.g))*.86);
  }
`;

// A single coverage mask, shared by the live folds, highlights and glow.
// Only the layout breakpoint changes the line breaks.
function writeDegree(degree, narrow) {
  const [dates,school,course]=Array.from(degree.children,el=>el.textContent);
  const tile=document.createElement('canvas');
  tile.width=narrow ? 768 : 1280;
  tile.height=narrow ? 452 : 352;
  const ctx=tile.getContext('2d');
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.fillStyle='white';
  // As with the sand cuts, keep each letter's lean and spacing stable
  // between visits. Only the light passing through the mask moves.
  let seed=7839;
  const random=()=> (seed=Math.imul(16807,seed)>>>0)/4294967296;
  function line(text,x,y,size,tilt) {
    ctx.font=size+'px Camaufalge, sans-serif';
    const widths=Array.from(text,c=>ctx.measureText(c).width+size*(c===' ' ? .27 : .055+.13*random()));
    const width=widths.reduce((a,b)=>a+b,0);
    const fit=Math.min(1,tile.width*.89/width);
    const phase=random()*Math.PI*2;
    ctx.save();
    ctx.translate(x*tile.width,y);
    ctx.rotate(tilt);
    ctx.scale(fit,.9+.1*fit);
    let cursor=-width/2;
    for(const [i,c] of Array.from(text).entries()){
      const center=cursor+widths[i]/2;
      cursor+=widths[i];
      if(c===' ') continue;
      const curve=phase+center/size*.69;
      ctx.save();
      ctx.translate(center,size*(.114*Math.sin(curve)+.19*(random()-.5)));
      ctx.rotate(.085*Math.cos(curve)+.30*(random()-.5));
      ctx.scale(.93+.14*random(),.89+.22*random());
      ctx.fillText(c,0,0);
      ctx.restore();
    }
    ctx.restore();
  }
  line(dates,.39,61,narrow?42:46,-.054);
  if (narrow) {
    const split=school.lastIndexOf(' ');
    line(school.slice(0,split),.45,161,87,-.045);
    line(school.slice(split+1),.54,259,87,.048);
    line(course,.5,371,52,-.033);
  } else {
    line(school,.5,174,92,-.036);
    line(course,.57,284,54,.039);
  }
  return new THREE.CanvasTexture(tile);
}

export async function createTree(canvas, degree) {
  await document.fonts.load('64px Camaufalge').catch(()=>{});
  let narrow;
  const renderer = new THREE.WebGLRenderer({canvas,alpha:true,depth:false,antialias:false});
  const scene = new THREE.Scene(), post = new THREE.Scene();
  const camera = new THREE.Camera();
  const target = new THREE.WebGLRenderTarget(1,1,{
    generateMipmaps:true, minFilter:THREE.LinearMipMapLinearFilter, depthBuffer:false
  });
  const texels = new Uint8Array(256*256);
  let state = 4119;
  for (let i=0;i<texels.length;i++) {
    state = (Math.imul(state,1664525) + 1013904223) >>> 0;
    texels[i] = state >>> 24;
  }
  const mist = new THREE.DataTexture(texels,256,256,THREE.RedFormat);
  mist.minFilter = mist.magFilter = THREE.LinearFilter;
  mist.wrapS = mist.wrapT = THREE.RepeatWrapping;
  mist.needsUpdate = true;
  const uniforms = {
    mist:{value:mist},
    lettering:{value:null}, inscription:{value:new THREE.Vector4()},
    softness: {value:LETTER_SOFTNESS[AURORA_PRESET]},
    formation: {value:0}, spring:{value:0}, inflation:{value:0},
    trunkPoint:{value:new THREE.Vector2()},
    origin: {value:new THREE.Vector2()}, scale: {value:new THREE.Vector2()},
    pointer: {value:new THREE.Vector2()}, branches: {value:target.texture},
    time:{value:0}, pixel:{value:1}, progress:{value:0}, level:{value:0}
  };
  const tree = new THREE.Mesh(growTree(),new THREE.ShaderMaterial({
    uniforms,vertexShader,fragmentShader,transparent:true,premultipliedAlpha:true,
    blending:THREE.AdditiveBlending, side:THREE.DoubleSide, forceSinglePass:true,
    depthTest:false,depthWrite:false
  }));
  const emitters=tree.geometry.userData.emitters;
  uniforms.ends={value:emitters.map(e=>e.end)};
  uniforms.routes={value:emitters.map(e=>new THREE.Vector2(e.length,e.lane))};
  tree.frustumCulled = false;
  scene.add(tree);

  // Pinpoint sparks peel away from real branch positions and travel left
  // with the wind. They share the bloom pass and recede in perspective.
  const motes = new THREE.BufferGeometry();
  const source = tree.geometry.attributes.position;
  const positions = new Float32Array(1450*3);
  for (let i=0; i<positions.length; i+=3) {
    state = (Math.imul(state,1664525)+1013904223) >>> 0;
    const index = state%source.count;
    positions[i] = source.getX(index);
    positions[i+1] = source.getY(index);
    positions[i+2] = source.getZ(index);
  }
  motes.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const sparks = new THREE.Points(motes,new THREE.ShaderMaterial({
    uniforms,transparent:true,premultipliedAlpha:true,
    blending:THREE.AdditiveBlending,depthTest:false,depthWrite:false,
    vertexShader: `
      uniform float time, pixel;
      uniform vec2 origin, scale;
      varying float energy;
      void main() {
        vec3 seed = fract(float(gl_VertexID)*vec3(.3413,.8837,.2671));
        float age = fract(time*(.08+.24*seed.z)+seed.x);
        vec3 p = position;
        p.x += age*(.04-.28*seed.y)+.032*sin(time*.41+seed.x*32.);
        p.y += age*.116*seed.z+.025*sin(age*8.+seed.y*50.);
        gl_Position = vec4((origin+p.xy*scale/(1.-p.z*.84))*2.-1.,0.,1.);
        gl_PointSize = max(1.6,(.0009+.002*seed.x)/pixel);
        energy = (.25+.75*seed.x)*sin(3.14159*age)*smoothstep(-.01,.06,p.y);
      }`,
    fragmentShader: `
      varying float energy;
      void main() {
        vec2 d = gl_PointCoord-.5;
        gl_FragColor = vec4(.33,.82,1.,0.)*energy*exp(-12.*dot(d,d));
      }`
  }));
  sparks.frustumCulled = false;
  scene.add(sparks);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,
    vertexShader: /* glsl */ `
      uniform float time;
      uniform vec2 pointer, routes[4];
      uniform vec3 ends[4];
      varying vec2 vUv;
      varying vec4 tips[4];
      ${swayShader}
      void main(){
        for(int i=0;i<4;i++) {
          vec3 end=sway(ends[i]);
          tips[i]=vec4(end.xy/(1.-.84*end.z),routes[i]);
        }
        vUv=uv;
        gl_Position=vec4(position,1.);
      }`,
    fragmentShader:composite
  }));
  plane.frustumCulled = false;
  post.add(plane);
  return {
    resize(width,height,dpr) {
      const ratio = Math.min(dpr, Math.sqrt(4600000/(width*height)));
      const aspect = width/height, portrait = aspect<.8;
      if(narrow!==portrait){
        narrow=portrait;
        // Texture storage is immutable once uploaded. Replace it when
        // switching between the three- and four-line layouts.
        uniforms.lettering.value?.dispose();
        uniforms.lettering.value=writeDegree(degree,narrow);
      }
      const tile=uniforms.lettering.value.image;
      const span=portrait ? .55 : Math.min(.405,.67/aspect);
      uniforms.inscription.value.set(portrait ? .315 : .285,portrait ? .878 : .835,span,
        span*aspect*tile.height/tile.width);
      renderer.setPixelRatio(ratio);
      renderer.setSize(width,height,false);
      target.setSize(canvas.width,canvas.height);
      uniforms.origin.value.set(portrait ? .72 : .81, portrait ? .636 : .564);
      uniforms.scale.value.set(portrait ? .68/aspect : Math.max(1./aspect,.56), portrait ? .762 : .91);
      uniforms.pixel.value = 1./canvas.height;
      uniforms.level.value = Math.log2(canvas.height/1000);
    },
    render(time,progress,x=0,y=0,cue) {
      uniforms.formation.value=cue.formation;
      uniforms.inflation.value=cue.inflation;
      uniforms.trunkPoint.value.copy(cue.trunkPoint)
        .sub(uniforms.origin.value).divide(uniforms.scale.value);
      uniforms.spring.value=cue.spring;
      uniforms.time.value = time;
      uniforms.progress.value = progress;
      uniforms.pointer.value.set(x,y);
      renderer.setRenderTarget(target);
      renderer.render(scene,camera);
      renderer.setRenderTarget(null);
      renderer.render(post,camera);
    }
  };
}
