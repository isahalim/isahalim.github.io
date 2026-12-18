import { sandGrain, sandHeight, sandLighting } from './sand-relief.js';
import * as THREE from './vendor/three.module.js';

const vector=(x,y,z)=>new THREE.Vector3(x,y,z);
const {smoothstep}=THREE.MathUtils;
const sides=[-1,1];

// Prepared from Robin Butler's Proportional Low Poly Man. See
// tools/prepare_carrier.mjs for the rig, added thumbs and subdivision.
export async function loadCarrier() {
  const response=await fetch(new URL('./assets/sculpture/carrier.mesh',import.meta.url));
  if(!response.ok) throw Error('Carrier mesh unavailable');
  const data=await response.arrayBuffer();
  const count=new DataView(data).getUint32(0,true);
  const bind=new Float32Array(data,4,14*6);
  const bones=[];
  function bone(a,b) {
    const bind=b.clone().sub(a);
    const length=bind.length();
    bind.normalize();
    const matrix=new THREE.Matrix4(), rotation=new THREE.Quaternion();
    const delta=vector(), shift=vector(), size=vector(1,1,1);
    const id=bones.length;
    bones.push(matrix);
    return {id,length,a,b,pose(from,to,roll=0,pitch=0) {
      delta.subVectors(to,from).normalize();
      rotation.setFromUnitVectors(bind,delta);
      if(roll) rotation.premultiply(new THREE.Quaternion().setFromAxisAngle(delta,roll));
      if(pitch) rotation.premultiply(new THREE.Quaternion().setFromAxisAngle(vector(0,0,1),pitch));
      shift.copy(a).applyQuaternion(rotation).negate().add(from);
      matrix.compose(shift,rotation,size);
    }};
  }
  function joint() {
    const offset=bones.length*6;
    return bone(vector().fromArray(bind,offset),vector().fromArray(bind,offset+3));
  }
  const spine=joint(),head=joint();
  const limbs=sides.map(s=>({
    s,upper:joint(),fore:joint(),hand:joint(),thigh:joint(),shin:joint(),foot:joint()
  }));
  const offset=4+bind.byteLength;
  const packed=new DataView(data,offset,10*count);
  const positions=new Float32Array(3*count),weights=new Float32Array(3*count);
  for(let i=0;i<count;i++) {
    const j=i*10;
    for(let d=0;d<3;d++) positions[3*i+d]=packed.getInt16(j+2*d,true)*.0001;
    weights[3*i]=packed.getUint8(j+6);
    weights[3*i+1]=packed.getUint8(j+7);
    weights[3*i+2]=packed.getUint16(j+8,true)/65535;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.setAttribute('joints',new THREE.BufferAttribute(weights,3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(data,offset+packed.byteLength),1));
  geometry.computeVertexNormals();
  return {geometry,bones,spine,head,limbs};
}

// Intersect the palm's direction with the same breathing shell as waveAt
// in sculptures.js, including the portrait's slight pointer rotation.
function radius(direction,time,inverse) {
  const d=direction.clone().applyQuaternion(inverse);
  d.x/=1+.06*Math.sin(time*.73);
  d.y/=1+.07*Math.sin(time*.61+2.1);
  d.z/=1+.06*Math.sin(time*.67+4.2);
  const scale=1/d.length();
  const {x,y,z}=d.multiplyScalar(scale);
  return scale*(1
    +.045*Math.sin((.811*x+.324*y+.486*z)*3.4+time*.85)
    +.028*Math.sin((-.365*x+.913*y+.183*z)*4.7-time*.72)
    +.018*Math.sin((.214*x-.456*y+.864*z)*6.1+time*.48)
    +.012*Math.sin((.702*x+.117*y-.702*z)*8.8-time*1.15)
    +.007*Math.sin((-.577*x-.577*y+.577*z)*13.2+time*1.7));
}

// The nearest sheet of the Blender render is sampled in screen space.
// Fit a quadratic over the stance, using the same projection and crest
// attenuation as the foreground wind. Positive Y in the rig points up.
function fitDune(canvas,profiles,curve) {
  if(!profiles) return;
  const ridge=new Uint16Array(profiles,3*1024*2,1024);
  const stage=canvas.closest('.stage').getBoundingClientRect();
  const bounds=canvas.parentElement.getBoundingClientRect();
  const cx=(bounds.left+bounds.width/2-stage.left)/stage.width;
  const unit=bounds.width/2;
  if(!unit || !stage.height) return;
  const mobile=stage.width/stage.height<.8;
  // The mobile composition crops horizontally and compresses height
  // through terrainUV's smoothstep. Undo that projection locally.
  const screenY=(bounds.top+bounds.height*.5-stage.top-floorY*unit)/stage.height;
  const v=THREE.MathUtils.clamp((screenY-.43)/.46,0,1);
  const scale=.78*stage.height/unit/(mobile ? 1-.07*6*v*(1-v)/.46 : 1);
  function height(x) {
    const u=cx+x*unit/stage.width;
    const sample=(mobile ? .311+.667*u : u)*1024-.5;
    const i=Math.floor(sample);
    return -scale*THREE.MathUtils.lerp(ridge[i],ridge[i+1],sample-i)/65535;
  }
  const span=.58, left=height(-span),right=height(span);
  curve.set((right-left)/(2*span),(left+right-2*height(0))/(2*span*span));
}
const floorY=-2.334;
// Project the front-back distance across each sole into the camera plane.
const depthScale=.17, soleCenter=.084;
function duneY(curve,x) {
  return floorY+x*(curve.x+curve.y*x);
}
const duneShader=/* glsl */ `
  uniform vec2 dune;
  float duneY(float x) {return ${floorY}+x*(dune.x+dune.y*x);}
`;

// Solve two fixed-length segments in the bend plane. Small variations of
// the pole let the knees and elbows brace independently under the load.
function hinge(a,b,root,end,pole) {
  const axis=end.clone().sub(root);
  const span=axis.length();
  axis.normalize();
  const along=(a.length*a.length-b.length*b.length+span*span)/(2*span);
  // Ease through near extension instead of snapping the knee straight.
  const slack=a.length*a.length-along*along;
  const reach=Math.sqrt(.0004+.5*(slack+Math.hypot(slack,.003)));
  pole.addScaledVector(axis,-axis.dot(pole)).normalize();
  const joint=root.clone().addScaledVector(axis,along).addScaledVector(pole,reach);
  a.pose(root,joint);
  b.pose(joint,end);
}

// Phase is measured in seconds. Keep the drifting breath, bracing and
// weight transfers periodic, without slowing down gravity for the sand.
const period=38;
const outTime=1.55, returnTime=1.85, pause=.44;
const shifts=[[16.3,29.9],[4.95,24.7]];
function brace(rig,t,group,amount,feet,curve) {
  const {spine,head,limbs}=rig;
  const phase=(t%period)/period;
  const wave=(n,offset=0)=>Math.sin(phase*Math.PI*2*n+offset);
  const beat=(at,width)=> {
    const d=Math.abs(((t-at+period*1.5)%period)-period*.5);
    return d>=width ? 0 : .5+.5*Math.cos(Math.PI*d/width);
  };
  const strain=beat(3.65,2.02)+.68*beat(15.25,2.33)+beat(23.86,1.92)+.77*beat(33.9,2.14);
  const heave=beat(5.9,1.52)+beat(18.1,1.97)+beat(25.92,1.71)+beat(36.13,1.48);
  const settle=beat(6.9,2.35)-beat(18.2,2.37)+beat(26.6,2.12)-.7*beat(31.8,2.06);
  const breath=wave(8,.8)*.009+wave(11)*.003;
  const effort=(.0009+.0023*strain)*(wave(39)+.37*wave(51));
  const lean=.025*wave(5)+.01*wave(8,1.6)+.041*settle;
  const sag=.112*strain;
  const dip=breath-sag+.022*heave+effort;
  const hip=spine.a.clone().add(vector(lean,dip,.016*wave(6)));
  const chest=spine.b.clone().add(vector(lean*.63+.014*wave(6),dip,.034*strain));
  spine.pose(hip,chest,.056*wave(4));

  // The nape braces against the load. Lean forward as the shoulders rise
  // so the back of the skull follows the outside of the rigid sphere.
  // Support the changing radius between the shoulder and the crown.
  const inverse=group.quaternion.clone().invert();
  const shoulderWave=radius(vector(-.045,-.863,.503).normalize(),t,inverse)-1;
  const crownWave=radius(vector(-.056,-.683,.728).normalize(),t,inverse)-1;
  const lift=.71*shoulderWave+.29*crownWave;
  group.position.y+=amount*(lift-sag);
  const neck=head.a.clone().applyMatrix4(rig.bones[spine.id]);
  neck.z+=.082+.044*heave-.027*strain;
  const clearance=crownWave-.68*lift;
  neck.z+=.7*(clearance+Math.hypot(clearance,.012));
  const crown=head.b.clone().sub(head.a);
  crown.x+=.034*wave(3)+.012*wave(8)+.039*settle;
  crown.y+=-.081-.035*strain+.016*heave+.009*wave(6);
  crown.z+=.074;
  head.pose(neck,crown.normalize().multiplyScalar(head.length).add(neck));


  for(const [index,{s,upper,fore,hand,thigh,shin,foot}] of limbs.entries()) {
    const side=s>0;
    const [early,late]=shifts[index];
    const elapsed=Math.min((t+period-early)%period,(t+period-late)%period);
    const back=elapsed-outTime-pause;
    const slide=smoothstep(elapsed,0,outTime)-smoothstep(back,0,returnTime);
    const reset=4*slide*(1-slide);
    const travel=side ? .108 : .096;
    const x=foot.a.x+s*travel*slide;
    const pitch=Math.atan(curve.x+2*curve.y*x);
    const ankle=vector(x,duneY(curve,x)+.081+.005*reset,foot.a.z+.028*slide);
    const toe=foot.b.clone().sub(foot.a);
    toe.x+=s*.012*reset;
    toe.y-=.005*reset;
    toe.z-=.009*slide;
    foot.pose(ankle,toe.add(ankle),0,pitch);
    feet[index].set(x,foot.a.z+soleCenter);
    const socket=thigh.a.clone().applyMatrix4(rig.bones[spine.id]);
    hinge(thigh,shin,socket,ankle,vector(s*(.26+.075*wave(6,s)+.094*reset),0,1));
    const shoulder=upper.a.clone().applyMatrix4(rig.bones[spine.id]);
    const grip=side ? beat(7.1,2.26)+beat(25.4,1.93) : beat(12.3,2.11)+beat(34.6,2.15);
    const shake=effort*s+.0016*wave(side?29:33,1.2);
    const palm=hand.b.clone().add(vector(s*(.037*grip+.008*wave(7,s)),.041*grip+shake+.013*wave(6,s),-.021*grip)).normalize();
    palm.multiplyScalar(radius(palm,t,inverse)+(side ? .003 : .017)).add(group.position);
    const wrist=hand.a.clone().sub(hand.b);
    wrist.x+=shake-.027*s*grip+.008*wave(9,s);
    wrist.z+=.033*grip;
    wrist.normalize().multiplyScalar(hand.length).add(palm);
    hand.pose(wrist,palm,grip*.21*s+.046*wave(8,s));
    hinge(upper,fore,shoulder,wrist,vector(s*(.69+.09*wave(6,s)+shake*2),-1,(side?-.13:.32)+.115*wave(6,s)));
  }
  return strain;
}

// Both the mesh and the released grains follow this skin. Fracture paths
// are in bind space, so the same seam opens and closes as the knees buckle.
const skin = /* glsl */ `
  attribute vec3 joints;
  uniform mat4 poses[14];
  uniform float erosion, side, pressure;
  mat4 pose() {
    return poses[int(joints.x)]*(1.-joints.z)+poses[int(joints.y)]*joints.z;
  }
  float threshold(vec3 p) {
    float clumps=grit(p,5.).r-.5;
    float dust=grit(p,19.).a-.5;
    return clamp(.36-.18*side*p.x+.13*(-p.y-1.4)+.51*clumps+.26*dust,.055,.74);
  }
`;
// Positive X is viewer-right. Both cavities and their grain emitters
// share the same anchors along the crack in the unposed mesh.
const vents=[vector(.052,-1.033,.61),vector(-.064,-1.234,.592)];
const fissures = /* glsl */ `
  // Staggered bends from the right base of the neck across the rib cage.
  float fault(float y) {
    float x=mix(.019,${vents[0].x},smoothstep(-.039,.077,y));
    x-=.039*smoothstep(.077,.109,y);
    x-=.009*smoothstep(.102,.166,y);
    x-=.051*smoothstep(.166,.209,y);
    x+=.009*smoothstep(.209,.229,y);
    x=mix(x,${vents[1].x},smoothstep(.229,.278,y));
    x-=.058*smoothstep(.278,.383,y);
    x+=.012*smoothstep(.383,.397,y);
    return x-.054*smoothstep(.397,.513,y);
  }
  float breach(vec3 p) {
    float y=-p.y-.956;
    float x=p.x-fault(y);
    float torn=.016*(grit(p,27.).a-.5)+.009*(grit(p,64.).r-.5);
    float r=min(length(vec2(x,(y-.077)*.26)),
                .004+length(vec2(x,(y-.278)*.29)));
    return r+torn+.060+max(.49-p.z,0.)-.074*pressure;
  }
  float fracture(vec3 p) {
    float y=-p.y-.956;
    float rough=.028*(grit(p,18.).x-.5)+.014*(grit(p,48.).z-.5);
    float split=abs(p.x-fault(y)+rough)+max(0.,y-.52);
    // Short tapered forks follow the clavicle and the curve of the ribs.
    float collar=abs(y-.077+.21*(p.x-.052)+rough)+max(0.,.052-p.x);
    float rib=abs(y-.17-.55*p.x-.018*sin(p.x*27.)+rough)+max(0.,-p.x);
    float lower=abs(p.x+.064-.32*(y-.278)+rough)+max(0.,.278-y);
    float fork=min(collar+.032*abs(p.x-.052),rib+.035*abs(p.x));
    fork=min(fork,lower+.032*abs(y-.278));
    float dist=min(split,.001+fork);
    return dist+.003*(grit(p,23.).b-.25)+max(0.,-.024-y)
      +max(0.,.382-p.z)+max(0.,p.z-.731);
  }
  float opening(vec3 p) {
    float weakness=grit(p,7.).g;
    float down=smoothstep(.96,1.46,-p.y);
    return smoothstep(.03+.32*down,.69+.31*down,pressure+.26*(weakness-.5));
  }
`;
export const carrierVertex = skin + fissures + /* glsl */ `
  varying float loss;
  void shapeCarrier(inout vec3 p,inout vec3 n) {
    mat4 skinMatrix=pose();
    loss=threshold(p);
    float widening=opening(p);
    float cut=(1.-smoothstep(.001,.032,fracture(p)))*widening;
    float shell=1.-smoothstep(-.014,.026,breach(p));
    p+=n*(.009*(grit(p,47.).g-.5)-.006*cut-.014*shell);
    p=(skinMatrix*vec4(p,1.)).xyz;
    n=mat3(skinMatrix)*n;
  }
`;
export const carrierFragment = 'uniform float erosion,pressure;\n' + fissures + /* glsl */ `
  varying float loss;
  uniform vec3 loadCenter;
  ${duneShader}
  uniform vec2 soles[2];
  void shadeCarrier(inout vec3 color,vec3 p,float grain) {
    if(loss+.105*(clamp(grain,0.,1.)-.5)<erosion) discard;
    float z=p.z-soles[p.x<0.?0:1].y;
    float floorHeight=duneY(p.x)-${depthScale}*z;
    float bank=.045*(grit(vec3(p.xy,0.),9.).r-.5)+.022*(grit(p,26.).x-.5);
    float depth=p.y-floorHeight-.002-bank-.016*(grain-.5)-.007*pressure;
    if(depth<0.) discard;
    if(!gl_FrontFacing) {
      if(pressure<.48 || erosion>.06 || stone.y< -1.43 || abs(stone.x)>.13) discard;
      color=vec3(.083,.044,.023)*(.57+grain);
      return;
    }
    float hole=breach(stone)+.008*(grain-.5);
    if(hole<0.) discard;
    float open=opening(stone);
    float gap=fracture(stone)+.009*(grit(stone,81.).b-.5);
    float size=.0012+.0038*open;
    float crack=1.-smoothstep(size*.24,size+.002,gap);
    float lip=1.-smoothstep(.002,.005+open*.005,gap);
    vec3 toOrb=loadCenter-p;
    float along=dot(toOrb,sun());
    float clear=length(toOrb-sun()*max(along,0.));
    float shade=mix(.46,1.,smoothstep(.68,1.28,clear));
    shade*=1.-.32*smoothstep(-1.48,-1.16,p.y)*(1.-smoothstep(.16,.56,p.z));
    float contact=smoothstep(.89,1.21,length(toOrb));
    // Warm reflected light from the ridge to the left and cool rim to the right.
    float low=1.-smoothstep(-2.3,-1.58,p.y);
    vec3 bounce=mix(vec3(.21,.13,.074),vec3(.074,.043,.03),smoothstep(-.47,.43,p.x));
    color=color*shade*mix(.6,1.,contact)+bounce*(.48+.52*low)*(.55+.9*grain);
    color+=vec3(.21,.15,.094)*open*lip*(1.-crack)*clamp(50.*dFdx(gap)+.4,0.,1.);
    color=mix(color,vec3(.126,.067,.031)*(.59+grain),crack*(.14+.79*open));
    color*=.35+.65*smoothstep(.0,.009,hole);
    color+=vec3(.19,.13,.07)*smoothstep(.005,.008,hole)*(1.-smoothstep(.008,.013,hole))*grain;
    color*=1.-low*(.24+.27*smoothstep(-.26,.35,p.x));
    color*=.58+.42*smoothstep(-2.38,-2.19,p.y);
    vec3 sand=mix(vec3(.355,.237,.168),vec3(.258,.203,.17),smoothstep(-.45,.45,p.x));
    color=mix(sand*(.61+.79*grain),color,smoothstep(0.,.026,depth));
  }
`;

// Stamp the posed undersides into a small patch of the dune. Its x axis
// follows the local contour, its y axis is foreshortened ground depth.
// Only exposed grains refill. Sliding back presses the same patch again.
function soleRelief(rig,curve) {
  const width=288,height=48;
  const depth=new Float32Array(width*height);
  const field=new Float32Array(depth.length);
  const bytes=new Uint8ClampedArray(depth.length*4);
  const texture=new THREE.DataTexture(new Uint8Array(bytes.buffer),width,height);
  // Keep the grain fixed in dune space as the feet move over it.
  let seed=3511;
  const random=()=>(seed=seed*16807%2147483647)/2147483647;
  const grit=sandGrain(random);
  const scale=.65;
  const shade=sandLighting(width,scale);
  const grains=Float32Array.from(depth,()=>random()-.5);
  const chips=depth.map((_,i)=>grit(i%width*.39/scale,Math.floor(i/width)*.39/scale));
  const clods=depth.map((_,i)=>grit(i%width*.11/scale,Math.floor(i/width)*.11/scale));
  const edges=new Float32Array(depth.length);
  texture.minFilter=texture.magFilter=THREE.LinearFilter;
  const {position,joints}=rig.geometry.attributes;
  const soles=rig.limbs.map(({foot})=>{
    const points=[];
    for(let i=0;i<position.count;i++) {
      if(joints.getX(i)===foot.id && position.getY(i)<foot.a.y-.087) {
        const vertex=vector().fromBufferAttribute(position,i);
        const along=(vertex.z-foot.a.z)/(foot.b.z-foot.a.z);
        const across=(vertex.x-foot.a.x)/(foot.b.x-foot.a.x);
        const contact=(1-smoothstep(Math.abs(along-.47),.34,.90))*
                      (1-smoothstep(Math.abs(across-.44),.35,.83));
        points.push({vertex,contact});
      }
    }
    return {foot,points};
  });
  const p=vector();
  let last=-Infinity;
  function stamp(t,pressure) {
    if(t>=last && t-last<1/40) return;
    const dt=t-last;
    if(dt<0 || dt>1) depth.fill(0);
    else {
      for(let i=0;i<depth.length;i++) {
        if(depth[i]>0) depth[i]=Math.max(0,depth[i]-dt*(.18+.052*clods[i]+.021*grains[i]));
      }
    }
    last=t;
    for(const {foot,points} of soles) {
      for(const {vertex,contact} of points) {
        p.copy(vertex).applyMatrix4(rig.bones[foot.id]);
        const offset=(foot.a.z+soleCenter-p.z)*depthScale;
        const sink=duneY(curve,p.x)+offset-p.y;
        if(sink<=0) continue;
        const load=contact*Math.min(1,sink*30+.08*pressure);
        const x=(p.x/1.8+.5)*width-.5;
        const y=(.5-offset/.30)*height-.5;
        // A sole drags a broad, low-pressure stroke along the ridge.
        // Feather the stroke along the slide before calculating its banks.
        for(let j=Math.floor(y)-4;j<=y+4;j++) {
          const dy=(j-y)/4;
          for(let k=Math.floor(x)-12;k<=x+12;k++) {
            const dx=(k-x)/12;
            const weight=1-dx*dx-dy*dy;
            if(weight<=0) continue;
            const i=j*width+k;
            depth[i]=Math.max(depth[i],load*weight*weight);
          }
        }
      }
    }
    // The shallow margins lose both height and contrast first. There is
    // no residual rim or grain when the wind has filled the depression.
    bytes.fill(0);
    for(let i=0;i<depth.length;i++) {
      const d=depth[i];
      if(!d) { field[i]=0; continue; }
      const edge=edges[i]=(d-.42)*11+chips[i]+1.6*clods[i]+.72*grains[i];
      field[i]=smoothstep(d,0,.48)*sandHeight(edge,.74,chips[i],clods[i],grains[i],0,0,false);
    }
    const reach=Math.ceil(13*scale)*width;
    for(let i=reach;i<depth.length-reach;i++) {
      if(!depth[i]) continue;
      const x=((i%width+.5)/width-.5)*1.8;
      const slope=-curve.x-2*curve.y*x;
      const opacity=.61*smoothstep(depth[i],0,.74);
      shade(bytes,field,i,edges[i],.65*grains[i]+.35*chips[i],slope,.045,false,opacity);
      // Premultiply before interpolation so even tiny ridges fade cleanly.
      for(let c=0;c<3;c++) bytes[i*4+c]*=bytes[i*4+3]/255;
    }
    texture.needsUpdate=true;
  }
  return {stamp,texture};
}

function impressions(uniforms,gritShader) {
  const plane=new THREE.PlaneGeometry(3.98,1.06);
  plane.translate(0,-2.29,-1.1);
  return new THREE.Mesh(plane,new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 ground;
      void main(){
        ground=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D tracks;
      uniform vec2 soles[2];
      uniform float erosion,pressure;
      ${gritShader}
      ${duneShader}
      varying vec2 ground;
      float oval(vec2 d,vec2 span) {
        d/=span;
        return exp(-dot(d,d));
      }
      void main(){
        vec2 p=vec2(ground.x,ground.y-duneY(ground.x));
        float noise=grit(vec3(ground,0.),9.).r-.5;
        float grain=grit(vec3(ground,0.),112.).a-.5;
        float shadow=.38*oval(p+vec2(.34,-.012),vec2(.71,.109));
        for(int i=0;i<2;i++) {
          vec2 heel=p-vec2(soles[i].x,0.);
          shadow+=.32*oval(heel,vec2(.088,.027))
                 +.23*oval(heel+vec2(.11,0.),vec2(.19,.044));
        }
        vec2 q=p+vec2(.006*noise,.010*noise+.008*grain);
        vec4 cut=texture2D(tracks,.5+q/vec2(1.8,-.30));
        float fade=1.-smoothstep(.08,.66,erosion+.12*noise);
        float edge=1.-smoothstep(1.4,1.91,abs(p.x));
        float shade=min(.78,shadow)*(1.-cut.a);
        float weight=shade+cut.a;
        vec3 color=(vec3(.10,.047,.022)*shade+cut.rgb)/max(.001,weight);
        gl_FragColor=vec4(color,weight*fade*edge*(.92+.08*pressure));
      }`
  }));
}

// The first layer trickles under gravity. The other two lift off the very
// same vertices removed by the gust, with a few larger puffs of fine dust.
function shedding(geometry,uniforms,gritShader) {
  const geo=new THREE.BufferGeometry();
  for(const key of ['position','normal','joints']) {
    const a=geometry.getAttribute(key);
    const values=new Float32Array(a.array.length*3);
    for(let k=0;k<3;k++) values.set(a.array,k*a.array.length);
    geo.setAttribute(key,new THREE.BufferAttribute(values,3));
  }
  const grains=new THREE.Points(geo,new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:gritShader+skin+fissures+`
      uniform float time,pointScale;
      ${duneShader}
      varying vec4 dust;
      varying float mist;
      void main() {
        float id=float(gl_VertexID);
        vec3 seed=fract((id+1.)*vec3(.61803399,.43859,.31371));
        float layer=floor(id/${geometry.attributes.position.count}.);
        vec3 p=(pose()*vec4(position,1.)).xyz;
        float age=fract(seed.x+time*(.76+.72*seed.y));
        float leave=erosion-threshold(position);
        mist=0.;
        float alpha;
        if(layer<.5) {
          float flow=smoothstep(.24,.88,sin(position.x*13.+position.y*8.+(time-age)*2.7));
          float breakage=pressure*(1.-smoothstep(.02,.096,fracture(position)));
          float drop=age*(.32+2.48*age);
          p+=normal*(.11*age-.004);
          p.y-=drop;
          p.x+=drop*(.17*(seed.z-.5)-.112)+.035*age*sin(8.*time+position.y);
          alpha=(.065+.26*flow+.41*pressure+1.42*breakage)*smoothstep(.0,.085,age);
          alpha*=1.-smoothstep(-.06,.055,leave);
        } else {
          float fly=max(0.,leave+.035*(seed.x-.5));
          mist=step(.936,seed.z);
          float drift=fly*(1.86+3.65*seed.y);
          p.x+=side*drift;
          p.y+=fly*(.84*seed.x+.83*sin(4.*position.x+8.*fly+5.*seed.z)+.5)-fly*fly*1.6;
          p.z+=fly*(seed.x-.5);
          alpha=smoothstep(-.024,.034,leave)*(1.-smoothstep(.07,.53,fly));
        }
        float ground=duneY(p.x);
        alpha*=smoothstep(ground-.04,ground+.05,p.y)*(1.-smoothstep(1.58,2.,abs(p.x)));
        vec3 mineral=mix(vec3(.36,.207,.105),vec3(1.,.87,.66),seed.y);
        dust=vec4(mineral,alpha*mix(.97,.108,mist));
        gl_PointSize=max(1.,pointScale*mix(.96+1.69*seed.z,21.+55.*seed.x,mist));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        if(dust.a<.002) gl_Position=vec4(2.,2.,2.,1.);
      }`,
    fragmentShader:`
      varying vec4 dust;
      varying float mist;
      void main() {
        float r=length(gl_PointCoord-.5);
        float mask=mix(1.-smoothstep(.16,.5,r),exp(-r*r*23.),mist);
        gl_FragColor=vec4(dust.rgb,dust.a*mask);
      }`
  }));
  grains.frustumCulled=false;
  return grains;
}

// Keep each little packet's release point in scene space. Sand already in
// flight must keep falling when the carrier straightens and the hole closes.
function spill(uniforms) {
  const samples=26, rate=24;
  const history=Array.from({length:2*samples},()=>new THREE.Vector4());
  const current=vector();
  const geo=new THREE.BufferGeometry();
  const count=3300;
  const points=new Float32Array(count*3);
  let seed=1851;
  for(let i=0;i<points.length;i++) points[i]=(seed=seed*16807%2147483647)/2147483647;
  geo.setAttribute('position',new THREE.BufferAttribute(points,3));
  const plumes=new THREE.Points(geo,new THREE.ShaderMaterial({
    uniforms:{...uniforms,history:{value:history}},
    depthWrite:false,transparent:true,
    vertexShader:`
      ${duneShader}
      uniform float time, pointScale, erosion, side;
      uniform vec4 history[${2*samples}];
      varying vec4 grain;
      void main() {
        float age=fract(position.x+time);
        int k=gl_VertexID%3==0?1:0;
        float frame=(time-age)*${rate}.;
        int i=int(mod(floor(frame),${samples}.));
        int j=(i+1)%${samples};
        vec4 source=mix(history[i*2+k],history[j*2+k],fract(frame));
        vec3 p=source.xyz;
        float size=position.z;
        float packet=.5+.5*cos(frame*1.56+4.*sin(frame*.32));
        float gap=(k==0?.020:.012)*source.w;
        p.x+=gap*(position.y*2.-1.)+.011*sin(frame*.8);
        p.y+=gap*(size-.5);
        p.z+=.024+age*(.32+.31*size);
        float drop=age*(.24+age*2.36);
        p.x+=age*((position.y-.5)*.21+.023*sin(3.*frame)-.056)-.24*drop;
        p.y-=drop;
        p.x+=side*erosion*(.8+size)*age;
        float height=p.y-duneY(p.x);
        float alpha=source.w*(.29+.64*packet)*smoothstep(-.015,.21,height);
        alpha*=smoothstep(.0,.13,age)*(1.-smoothstep(.04,.41,erosion));
        vec3 tint=mix(vec3(.39,.223,.112),vec3(1.,.87,.68),size);
        grain=vec4(tint*(.56+.51*smoothstep(.06,.32,age)),alpha);
        gl_PointSize=max(1.,pointScale*(1.22+1.65*size));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec4 grain;
      void main(){
        gl_FragColor=vec4(grain.rgb,grain.a*(1.-smoothstep(.22,.5,length(gl_PointCoord-.5))));
      }`
  }));
  plumes.frustumCulled=false;
  let last=-Infinity,until=-Infinity;
  function advance(t) {
    const frame=Math.floor(t*rate);
    const load=uniforms.pressure.value;
    if(t<last/rate || frame-last>samples) {
      for(const sample of history) sample.w=0;
      until=-Infinity;
    }
    if(load>.54) until=t+1;
    plumes.visible=t<until;
    for(let i=Math.max(last+1,frame-samples+1);i<=frame;i++) {
      for(let k=0;k<2;k++) {
        current.copy(vents[k]).applyMatrix4(uniforms.poses.value[0]);
        history[2*((i+samples)%samples)+k].set(current.x,current.y,current.z,smoothstep(load,k ? .68 : .54,.96));
      }
    }
    last=frame;
  }
  return {plumes,advance};
}

export function createCarrier(scene,canvas,material,gritShader,rig,profiles) {
  const feet=[new THREE.Vector2(),new THREE.Vector2()];
  const curve=new THREE.Vector2(.16,0);
  const relief=soleRelief(rig,curve);
  const u=material.uniforms;
  Object.assign(u,{
    poses:{value:rig.bones},soles:{value:feet},dune:{value:curve},tracks:{value:relief.texture},pressure:{value:0},
    loadCenter:{value:vector()},erosion:{value:0},side:{value:-1}
  });
  const figure=new THREE.Mesh(rig.geometry,material);
  figure.frustumCulled=false;
  const print=impressions(u,gritShader), grains=shedding(rig.geometry,u,gritShader);
  print.renderOrder=-1;
  const root=new THREE.Group();
  const {plumes,advance}=spill(u);
  root.add(figure,print,grains,plumes);
  scene.add(root);
  let previous;
  function update(group,t,progress) {
    const distance=Math.min(progress,4-progress);
    const elevation=1-smoothstep(distance,.38,.93);
    if(previous!==elevation) {
      canvas.parentElement.style.setProperty('--carrying',elevation);
      previous=elevation;
    }
    root.visible=distance<.87;
    group.position.x=0;
    if(!root.visible) return;
    const amount=1-smoothstep(distance,.07,.54);
    u.erosion.value=distance*1.53;
    u.side.value=progress>3 ? 1 : -1;
    u.pressure.value=brace(rig,t,group,amount,feet,curve);
    if(distance<.44) relief.stamp(t,u.pressure.value);
    advance(t);
    u.loadCenter.value.copy(group.position);
    figure.visible=u.erosion.value<.8;
    grains.geometry.setDrawRange(0,rig.geometry.attributes.position.count*(distance===0?1:3));
  }
  return {update,resize:()=>fitDune(canvas,profiles,curve)};
}
