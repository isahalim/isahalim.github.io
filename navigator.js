import * as THREE from './vendor/three.module.js';
import { sandstone, gritShader } from './weathering.js?v=24';
import { createGround, duneShader, floorY } from './navigator-ground.js?v=3';
export { loadFace } from './navigator-face.js';
import { eyeHeight, navigatorModel } from './navigator-model.js?v=2';
import { createWeave } from './navigator-weave.js';

const {smoothstep,damp}=THREE.MathUtils;
const {sin,cos,PI}=Math;
const chestHeight=2.78;
const eyeLine=eyeHeight+.055;
const neckDepth=.16, eyeDepth=.142;

// Keep the cloth, metalwork and grain emitters in one coordinate system.
// The underdress conforms to the ridge. The free lower edge of the cloak
// carries two travelling folds, delayed as they descend from the shoulders.
const pose = duneShader + /* glsl */ `
  // posture = upper body lean and lift. airflow = yaw, wind, drift, gust.
  uniform vec2 posture;
  uniform vec4 airflow;
  uniform mat3 mountTurn, spin;
  uniform float morph;
  const float eyes=${eyeHeight};
  // Keep the direction of each point on the garment as it rolls into
  // the spherical core shared by the globe and the unfolding lattice.
  vec3 radial(vec3 p) { return normalize(p*vec3(1.,.68,1.)); }
  vec3 gather(vec3 p) { return spin*mix(p,.925*radial(p),morph); }
  // Helmet, collar, fasteners and the fabric under them move as one.
  vec3 mount(vec3 p,vec2 stance,mat3 turn) {
    const vec3 pivot=vec3(0.,${chestHeight},0.);
    return pivot+turn*(p-pivot)+
      vec3(stance.x,duneY(0.)+stance.y,-.17*stance.y);
  }
  const float fastening=2.65;
  vec3 drape(vec3 p,float clock,vec2 stance,vec4 flow,mat3 rotation) {
    vec3 rigid=mount(p,stance,rotation);
    if(p.y>=fastening) return rigid;
    float lean=stance.x, lift=stance.y;
    float yaw=flow.x, wind=flow.y, drift=flow.z, gust=flow.w;
    float h=p.y;
    float chest=smoothstep(.64,3.24,h);
    // Only the phase-change spin can move the planted hem.
    float a=yaw*smoothstep(.55,fastening,h);
    mat2 turn=mat2(cos(a),-sin(a),sin(a),cos(a));
    float slack=smoothstep(.52,.78,h)*(1.-smoothstep(.73,3.13,h));
    float flutter=p.x*5.4+p.z*2.6-2.65*drift-1.7*h*wind;
    float fold=sin(flutter+.66*sin(1.55*clock-1.25*h))
               +.38*sin(2.35*flutter+1.36*clock+.72*h);
    float breeze=slack*(.75+.25*sin(clock*1.67+1.75*h)+.78*gust);
    float billow=breeze*(.039*fold+.025*sin(4.*p.z+2.2*h+clock*2.1));
    p.xz*=1.+billow+lift*vec2(.52,1.06)*chest;
    p.xz=turn*p.xz;
    p.x+=lean*chest+wind*breeze*(.118+.032*fold);
    float bank=mix(duneY(p.x)-.17*p.z,duneY(0.),smoothstep(.06,.86,h));
    p.y+=bank+lift*chest+breeze*(.033*fold+.068*smoothstep(.18,.93,p.x*wind));
    return mix(p,rigid,smoothstep(1.55,fastening,h));
  }
`;

// The same irregular advancing edge cuts the sand, face and glass and
// detaches loose grains. Parametrise by scroll distance so a reversal
// reassembles each remaining piece without resetting an animation timer.
const erosion = /* glsl */ `
  uniform float erosion, sweep;
  float release(vec3 p) {
    float edge=.65-.185*abs(p.y)+sweep*.21*p.x;
    return clamp(edge+.21*(grit(p,3.6).y-.5)+.135*(grit(p,13.).x-.5),.076,.93);
  }
`;
export const navigatorVertex = pose + /* glsl */ `
  attribute vec2 finish;
  varying vec4 work;
  varying vec3 cloth;
  void shapeNavigator(inout vec3 p,inout vec3 n) {
    work=vec4(uv,finish);
    p+=n*(.005*(grit(position,32.).g-.5));
    if(p.y>=fastening) {
      p=mount(p,posture,mountTurn);
      n=mountTurn*n;
    } else {
      // Differentiate the moving surface, so light rolls with each fold.
      vec3 axis=abs(n.y)>.9 ? vec3(1.,0.,0.) : vec3(0.,1.,0.);
      vec3 u=normalize(cross(axis,n))*.006, v=cross(n,u);
      vec3 pu=drape(p+u,time,posture,airflow,mountTurn);
      vec3 pv=drape(p+v,time,posture,airflow,mountTurn);
      p=drape(p,time,posture,airflow,mountTurn);
      n=normalize(cross(pu-p,pv-p));
    }
    cloth=p;
    vec3 outward=radial(p);
    n=spin*mix(n,outward*sign(dot(n,outward)),morph);
    p=gather(p);
  }
`;
export const navigatorFragment = duneShader + erosion + /* glsl */ `
  uniform sampler2D cape, stole;
  varying vec4 work;
  varying vec3 cloth;
  float inlay() {
    if(abs(work.z-1.)<.5) return texture2D(cape,work.xy).r;
    if(abs(work.z-2.)<.5) return texture2D(stole,work.xy).r;
    return 0.;
  }
  void shadeNavigator(inout vec3 color,vec3 p,float grain,float thread,vec3 n) {
    float rim=release(cloth)+.134*(grain-.5)-erosion;
    if(rim<0.) discard;
    float depth=p.y-duneY(p.x)+.17*p.z-.032*(grit(p,23.).y-.5)-.018*(grain-.5);
    if(depth<0.) discard;
    float metal=abs(work.z-3.)<.5 ? 1. : thread;
    float low=1.-smoothstep(-2.25,-1.,p.y);
    float lit=max(0.,dot(n,sun()));
    float sheen=pow(max(0.,dot(n,normalize(sun()+vec3(0.,0.,1.)))),12.);
    vec3 bounce=mix(vec3(.186,.103,.052),vec3(.088,.051,.034),smoothstep(-.63,.63,p.x));
    color+=bounce*(.61+.85*grain);
    color=mix(color,color*vec3(.95,.66,.33)+vec3(.26,.142,.034)*(.25+sheen+.33*lit),metal);
    color*=work.w*(1.-.23*low);
    if(work.z>3.5) color=vec3(.098,.048,.024)*(.74+.42*grain);
    color*=.52+.48*smoothstep(0.,.13,depth);
    vec3 bank=mix(vec3(.36,.24,.17),vec3(.25,.20,.17),smoothstep(-.42,.42,p.x));
    color=mix(bank*(.57+.88*grain),color,smoothstep(0.,.033,depth));
    color+=vec3(.43,.31,.16)*(1.-smoothstep(0.,.075,rim))*grain;
  }
`;

const visorVertex = pose + /* glsl */ `
  varying vec3 N, local, world;
  #ifdef PORTRAIT
    uniform mat3 faceTurn;
    uniform vec3 gaze;
    uniform sampler2D scan;
    uniform vec2 scanScale;
    attribute float tone;
    varying float value;
    // Sample the same scan as the rest of the face. For parts normally
    // hidden under either lid, use the visible side at the same radius.
    float eyeSample(vec2 p,vec2 origin) {
      float r=length(p*vec2(1.,1.16));
      float edge=smoothstep(.025,.048,abs(p.y)+.24*abs(p.x));
      float side=p.x<0. ? -1. : 1.;
      vec2 samplePoint=mix(p,vec2(side*r,-.008),edge);
      samplePoint.x=clamp(samplePoint.x,-.056,.056);
      samplePoint.y=clamp(samplePoint.y,-.022,.015);
      return texture2D(scan,origin+samplePoint*scanScale).r;
    }
    float portrait(inout vec3 p) {
      // Landmarks in the neutral head frame of navigator-face.mesh.
      vec2 iris=p.x<0. ? vec2(-.224,.003) : vec2(.235,.006);
      vec2 q=p.xy-iris;
      if(abs(q.x)>.105 || abs(q.y)>.065) return tone;
      float x=(abs(p.x)-.225)/.102;
      float arch=1.-x*x;
      float y=p.y-sign(p.x)*.0024;
      float upper=-.012+.041*arch;
      float lower=-.012-(.017+.004*x)*arch;
      float aperture=smoothstep(-.003,.013,min(upper-y,y-lower));
      // The upper lid rises and falls a fraction with vertical gaze.
      p.y+=.025*gaze.y*max(0.,arch)*(1.-smoothstep(.006,.04,abs(upper-y)));
      if(aperture==0.) return tone;

      const float radius=.103;
      vec3 surface=vec3(q,sqrt(max(0.,radius*radius-dot(q,q))));
      vec3 right=normalize(vec3(gaze.z,0.,-gaze.x));
      vec2 rotated=vec2(dot(surface,right),dot(surface,cross(gaze,right)));
      vec2 size=vec2(textureSize(scan,0));
      vec2 origin=(vec2(uv.x,1.-uv.y)*(size-1.)+.5)/size-q*scanScale;
      // Transfer only the change in luminance. Keep the original creases,
      // shadows and highlights at rest and shade the whole face together.
      float change=eyeSample(rotated,origin)-eyeSample(q,origin);
      return clamp(tone+aperture*change,0.,1.);
    }
  #endif
  void main() {
    #ifdef PORTRAIT
      local=position;
      value=portrait(local);
      vec3 pivot=vec3(0.,${eyeLine},${neckDepth});
      world=mount(pivot+faceTurn*(local*.457+vec3(0.,0.,${eyeDepth})),posture,mountTurn);
      N=spin*mountTurn*faceTurn*normal;
    #else
      local=position-vec3(0.,eyes,0.);
      world=mount(position,posture,mountTurn);
      N=spin*mountTurn*normal;
    #endif
    gl_Position=projectionMatrix*modelViewMatrix*vec4(gather(world),1.);
  }
`;
const windowShader = gritShader + erosion + /* glsl */ `
  varying vec3 N, local, world;
  uniform float vapor, reveal, time;
  void cut() {
    if(release(world)+.11*(grit(world,162.).r-.5)<erosion) discard;
  }
`;
const faceFragment = windowShader + /* glsl */ `
  varying float value;
  void main() {
    cut();
    vec3 n=normalize(N);
    float key=smoothstep(-.75,.94,dot(n,normalize(vec3(.83,.61,.45))));
    float hood=(1.-smoothstep(.23,.485,local.y))*(1.-smoothstep(.31,.515,abs(local.x)));
    float light=(.15+.79*key)*pow(value,1.55)*hood;
    vec3 color=vec3(.043,.018,.012)+vec3(.94,.68,.45)*light*(.47+.47*reveal);
    color+=vec3(.34,.55,.72)*max(0.,n.x)*value*.14*hood;
    gl_FragColor=vec4(color,1.);
  }
`;

// Thin amber glass. Reflected light from the tree breaks into strands
// around the right edge. Condensation rises from the mouth, accumulating
// first at the cooler rim, then thinning to a window around the eyes.
const glassFragment = windowShader + /* glsl */ `
  float glow(float d,float width) {return exp(-d*d/(width*width));}
  void main() {
    cut();
    vec3 n=normalize(N);
    vec3 ray=reflect(vec3(0.,0.,-1.),n);
    float edge=1.-abs(n.z);
    vec2 p=local.xy/vec2(.338,.421);
    vec3 air=vec3(p*1.85,time*.29);
    air.y-=vapor*.76;
    float wisp=grit(air,1.5).r+.43*grit(air,3.7).b+.22*grit(air,8.1).g;
    vec2 mist=p-vec2(.055*sin(air.y*6.+time),-.46+vapor*.43);
    float cloud=exp(-dot(mist,mist)*1.56)*smoothstep(.11,1.32,wisp);
    float fog=vapor*(.14+cloud+.23*edge*wisp);
    float dust=grit(local,122.).a-.5;
    float stain=grit(local,16.).g+.46*grit(local,51.).r-.73;
    vec3 amber=vec3(.344,.155,.049);
    vec3 tint=mix(vec3(.058,.022,.010),amber,.27+.28*ray.y+.60*edge+.11*stain);
    tint+=vec3(.47,.231,.071)*glow(edge-.54,.28)*(.38+.18*wisp);
    tint+=vec3(.33,.292,.236)*fog+.052*dust;

    float arc=ray.x-.15*ray.y+.039*sin(ray.y*7.);
    float tree=glow(arc-.76,.14)+.48*glow(arc-.66,.024)+.27*glow(arc-.92,.038);
    float sky=glow(ray.y-.36-.19*ray.x,.055)+.27*glow(ray.y-.64,.23);
    vec3 glint=vec3(.52,.78,1.)*tree*smoothstep(-.28,.52,ray.y)*(1.-smoothstep(-.34,.38,ray.z));
    glint+=vec3(.44,.65,.76)*sky*edge*.55;
    glint+=vec3(1.,.68,.32)*glow(arc+.88,.089)*smoothstep(.15,.8,edge);
    glint+=vec3(.82,.96,1.)*pow(max(0.,dot(ray,normalize(vec3(.88,.46,.1)))),44.);
    float alpha=clamp(.819-.217*reveal+.48*edge+.24*fog,.55,.99);
    gl_FragColor=vec4(tint+glint*(.92+.19*stain+.17*dust)/alpha,alpha);
  }
`;

// Seeds are fixed on the real surfaces. Fine grains stay aloft longer,
// while a second, denser set follows the erosion front during a turn.
function sandfall(model,uniforms) {
  const surface=model.body.attributes.position;
  const count=surface.count, loose=16000;
  const sources=new Float32Array(3*(count+loose));
  const seeds=new Float32Array(3*(count+loose));
  let state=39283;
  const random=()=>(state=state*16807%2147483647)/2147483647;
  for(let i=0;i<count+loose;) {
    const k=i<loose ? Math.floor(random()*count) : i-loose;
    // Some grains shed together, drawing short rivulets from the folds.
    const packet=i<loose && random()<.12;
    const end=packet ? Math.min(loose,i+8+Math.floor(14*random())) : i+1;
    const phase=random(), rate=random();
    for(;i<end;i++) {
      sources.set([surface.getX(k),surface.getY(k),surface.getZ(k)],3*i);
      seeds.set([phase+(packet ? random()*.077 : 0),rate,random()],3*i);
    }
  }
  // Sample the cloth at the time each drip left it, so a new gust or
  // head turn cannot move the origin of a trail already in flight.
  const samples=18, hz=11;
  const stances=Array.from({length:samples},()=>new THREE.Vector2());
  const flows=Array.from({length:samples},()=>new THREE.Vector4());
  const turns=Array.from({length:samples},()=>new THREE.Matrix3());
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(sources,3));
  geometry.setAttribute('seed',new THREE.BufferAttribute(seeds,3));
  const sand=new THREE.Points(geometry,new THREE.ShaderMaterial({
    uniforms:{...uniforms,stances:{value:stances},flows:{value:flows},turns:{value:turns}},
    transparent:true, depthWrite:false,
    vertexShader: gritShader + pose + erosion + /* glsl */ `
      attribute vec3 seed;
      varying vec4 grain;
      uniform float pointScale, time;
      uniform vec2 stances[${samples}];
      uniform vec4 flows[${samples}];
      uniform mat3 turns[${samples}];
      void main() {
        vec3 p;
        float opacity=1., diameter=.9+1.61*seed.z;
        if(gl_VertexID<${loose}) {
          float life=fract(seed.x+time*(.72+.44*seed.y));
          float age=life/(.72+.44*seed.y);
          float birth=time-age;
          float frame=birth*${hz}.;
          int i=int(mod(floor(frame),${samples}.)), j=(i+1)%${samples};
          float f=fract(frame);
          vec2 past=mix(stances[i],stances[j],f);
          vec4 flow=mix(flows[i],flows[j],f);
          mat3 turn=turns[i]*(1.-f)+turns[j]*f;
          p=drape(position,birth,past,flow,turn);
          float fall=age*(.21+1.78*age);
          float outflow=.5+.5*sin(9.*p.x+5.*p.z+birth*2.4);
          opacity=(outflow*outflow+.14)*smoothstep(0.,.06,life)*(1.-smoothstep(.64,.97,life));
          opacity*=1.-smoothstep(.0,.31,morph);
          // The loose grit slips down the flared wrap before the wind catches it.
          p.xz+=normalize(position.xz+vec2(.0001))*age*(.18+.20*seed.y);
          p.z+=.13*age*seed.z;
          p.y-=fall;
          float drift=airflow.z-flow.z;
          p.x+=age*(seed.z-.5)*.086+drift*(.10+.45*age+.18*airflow.w)*(.51+seed.y);
        } else {
          p=drape(position,time,posture,airflow,mountTurn);
          float edge=release(p)+.134*(seed.x-.5);
          p=gather(p);
          float age=clamp((erosion-edge+.047)*1.57,0.,1.);
          opacity=smoothstep(.0,.092,age)*(1.-smoothstep(.32,.93,age));
          float gustSpeed=.44+1.23*seed.z+.36*airflow.w;
          float angle=-sweep*age*(1.5+seed.x);
          p.xz=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*p.xz;
          p.x+=sweep*age*gustSpeed+age*(seed.y-.5)*.52;
          p.y+=age*(seed.y*1.76-.47-.61*age-.67*smoothstep(.5,1.8,p.y))+age*.18*sin(7.*p.x+time);
          p.z+=age*(seed.x-.24);
          diameter*=1.37;
        }
        opacity*=1.-smoothstep(.94,1.25,erosion);
        opacity*=smoothstep(0.,.076,p.y-duneY(p.x)+.17*p.z);
        opacity*=1.-smoothstep(1.6,2.02,max(abs(p.x),p.y));
        float light=smoothstep(-.86,.97,p.x+.22*p.y);
        vec3 tint=mix(vec3(.44,.28,.129),vec3(1.08,.87,.59),seed.y);
        tint+=vec3(.14,.29,.48)*light*light;
        grain=vec4(tint*(.7+.5*light),opacity*.90);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=max(1.,diameter*pointScale);
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 grain;
      void main() {
        gl_FragColor=vec4(grain.rgb,grain.a*(1.-smoothstep(.21,.53,length(gl_PointCoord-.5))));
      }`
  }));
  sand.frustumCulled=false;
  let last=-Infinity;
  function update(t,turning) {
    const frame=Math.floor(t*hz);
    const reset=frame<last || frame-last>=samples-1;
    for(let k=reset ? frame-samples+2 : last+1;k<=frame+1;k++) {
      const i=(k+samples)%samples;
      stances[i].copy(uniforms.posture.value);
      flows[i].copy(uniforms.airflow.value);
      flows[i].z+=(k/hz-t)*flows[i].y;
      turns[i].copy(uniforms.mountTurn.value);
    }
    last=frame;
    geometry.setDrawRange(0,loose+(turning ? count : 0));
  }
  return {sand,update};
}

export function createNavigator(scene,canvas,profiles,face,shared,material) {
  const model=navigatorModel();
  const weave=createWeave();
  const u={...shared,
    cape:{value:weave.cape}, stole:{value:weave.stole},
    mountTurn:{value:new THREE.Matrix3()}, spin:{value:new THREE.Matrix3()}, morph:{value:0},
    faceTurn:{value:new THREE.Matrix3()}, gaze:{value:new THREE.Vector3(0,0,1)},
    posture:{value:new THREE.Vector2()}, airflow:{value:new THREE.Vector4()},
    reveal:{value:0}, vapor:{value:0}, erosion:{value:0}, sweep:{value:-1}
  };
  const ground=createGround(scene,canvas,profiles,u);
  const root=new THREE.Group();
  function add(geometry,shader) {
    const mesh=new THREE.Mesh(geometry,shader);
    mesh.frustumCulled=false;
    root.add(mesh);
  }
  const shader=material(sandstone,{NAVIGATOR:1});
  Object.assign(shader.uniforms,u);
  shader.side=THREE.DoubleSide;
  add(model.body,shader);
  // Reuse the mesh's original luminance buffer for eye rotation. The
  // scan rows follow the jaw, so use their spacing at the eye line.
  const width=face.parameters.widthSegments+1, height=face.parameters.heightSegments+1;
  const scan=new THREE.DataTexture(face.attributes.tone.array,width,height,THREE.RedFormat);
  scan.magFilter=scan.minFilter=THREE.LinearFilter;
  scan.needsUpdate=true;
  const positions=face.attributes.position;
  const row=width*Math.round(positions.getY(0)/(positions.getY(0)-positions.getY(width)));
  const scanScale=new THREE.Vector2(1/(width*(positions.getX(row+1)-positions.getX(row))),
      1/(height*(positions.getY(width)-positions.getY(0))));
  add(face,new THREE.ShaderMaterial({
    uniforms:{...u,scan:{value:scan},scanScale:{value:scanScale}},
    defines:{PORTRAIT:1},vertexShader:visorVertex,fragmentShader:faceFragment
  }));
  add(model.glass,new THREE.ShaderMaterial({
    uniforms:u, vertexShader:visorVertex,fragmentShader:glassFragment,
    side:THREE.BackSide,transparent:true,depthWrite:false
  }));
  const stream=sandfall(model,u);
  stream.sand.renderOrder=1;
  root.add(stream.sand);
  scene.add(root);

  const rotation=new THREE.Matrix4(), angles=new THREE.Euler(0,0,0,'YXZ');
  const target=new THREE.Vector2(), head=new THREE.Vector2(), shoulders=new THREE.Vector2();
  const center=new THREE.Vector3(), inverse=new THREE.Matrix3();
  let unit=1, originX=0, originY=0, lastTime=0, tracking=0;
  function resize() {
    // Fit the resting contact patch even when another phase is showing.
    const style=canvas.parentElement.style;
    const before=style.getPropertyValue('--grounded');
    style.setProperty('--grounded',1);
    ground.resize();
    // Read the grounded canvas once on resize, including the mobile offset.
    const rect=canvas.getBoundingClientRect();
    unit=rect.width/4.10 || 1;
    originX=rect.left+.5*rect.width;
    originY=rect.top+2.05*unit;
    style.setProperty('--grounded',before);
  }
  let lastHeight;
  function update(group,t,progress,x,y,cue) {
    const distance=Math.min(progress,4-progress);
    const height=1-smoothstep(distance,.32,.88);
    if(height!==lastHeight) {
      canvas.parentElement.style.setProperty('--grounded',height);
      lastHeight=height;
    }
    const formed=smoothstep(distance,.18,.53);
    group.visible=formed>0;
    group.scale.setScalar(Math.max(.001,formed));
    root.visible=distance<.66;
    const pressure=1-smoothstep(distance,.045,.335);
    ground.update(pressure);
    const dt=Math.max(0,t-lastTime);
    lastTime=t;
    const active=cue?.tracking ?? !!(x||y);
    tracking=t===0 ? 0 : damp(tracking,active ? 1 : 0,active ? 15 : 5,dt);
    // Ease out at the last pointer position instead of following the
    // background's return to screen center on pointer leave.
    if(active) target.set(((1+x)*innerWidth*.5-originX)/unit,(originY-(1+y)*innerHeight*.5)/unit);
    const {x:px,y:py}=target;
    // Eyes respond to the smoothed cursor directly. The head catches up
    // inside the window, then the shoulders follow with more inertia.
    const tx=tracking*Math.tanh(px/3.2);
    const ty=tracking*Math.tanh((py-floorY-eyeLine)/2.4);
    if(t===0) {
      head.set(0,0);
      shoulders.set(0,0);
    }
    head.set(damp(head.x,tx,6.5,dt),damp(head.y,ty,6.5,dt));
    shoulders.set(damp(shoulders.x,head.x,3.4,dt),damp(shoulders.y,head.y,3.4,dt));
    const yaw=(-.055+.119*sin(.72*t-.42))*(1-.74*tracking)+.09*shoulders.x;
    if(!root.visible) return;

    // Resume the unprompted glances when the pointer leaves the page.
    const glance=(at,duration)=>{
      const dt=(t+9-at)%18-9;
      return 1-smoothstep(Math.abs(dt),duration*.32,duration);
    };
    const look=(glance(4.52,2.18)-.94*glance(8.24,2.45)+.68*glance(13.4,1.95)
      -.52*glance(17.52,1.65))*(1-tracking);
    const phase=t*1.32+.19*sin(.94*t)+.50;
    const breath=.5-.5*cos(phase);
    const exhale=(1-sin(phase+.11))*.5;
    const lift=.045*breath+.012*cos(t*1.94);
    const lean=.056*sin(.89*t+.23)+.031*look+.022*shoulders.x;
    u.posture.value.set(lean,lift);
    u.airflow.value.set(yaw,shared.wind.value,cue?.drift ?? -t,sin(PI*(cue?.gust??0)));
    u.spin.value.setFromMatrix4(rotation.makeRotationFromQuaternion(group.quaternion));
    u.morph.value=smoothstep(distance,.095,.50);
    u.erosion.value=1.25*smoothstep(distance,.12,.66);
    u.sweep.value=progress>3 ? 1 : -1;
    u.vapor.value=exhale**1.6;
    u.reveal.value=1-smoothstep(exhale,.15,.96);
    angles.set(-.038*shoulders.y-.028*look+.016*sin(.89*t)-.018*breath,
        yaw+.13*look+.035*shoulders.x+.013*sin(1.75*t),
        -.012*sin(.93*t)-.008*look);
    u.mountTurn.value.setFromMatrix4(rotation.makeRotationFromEuler(angles));
    angles.set(-.085*head.y-.04*look,.115*head.x+.14*look,0);
    u.faceTurn.value.setFromMatrix4(rotation.makeRotationFromEuler(angles));

    // Track from the moving eye line and undo both rotations so the gaze
    // stays fixed on the target as the body catches up.
    center.set(0,0,eyeDepth).applyMatrix3(u.faceTurn.value);
    center.y+=eyeLine-chestHeight;
    center.z+=neckDepth;
    center.applyMatrix3(u.mountTurn.value);
    center.x+=lean;
    center.y+=floorY+chestHeight+lift;
    inverse.multiplyMatrices(u.mountTurn.value,u.faceTurn.value).transpose();
    const azimuth=.73*Math.tanh((px-center.x)/3.2);
    const elevation=.40*Math.tanh((py-center.y)/2.4);
    const gaze=u.gaze.value;
    gaze.set(sin(azimuth)*cos(elevation),sin(elevation),cos(azimuth)*cos(elevation)).applyMatrix3(inverse);
    gaze.x=THREE.MathUtils.clamp(gaze.x,-.34,.34)*tracking+.12*look;
    gaze.y=THREE.MathUtils.clamp(gaze.y,-.165,.14)*tracking+.035*look;
    gaze.z=Math.sqrt(1-gaze.x*gaze.x-gaze.y*gaze.y);
    stream.update(t,distance>.12);
  }
  return {update,resize};
}
