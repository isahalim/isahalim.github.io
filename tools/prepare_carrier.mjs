// node tools/prepare_carrier.mjs /path/to/proportional-low-poly-man-free-download-0bfd0e2b.glb
// Robin Butler, CC BY 4.0. Source and exact export in assets/sculpture/CREDITS.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { Vector3 } from '../vendor/three.module.js';

const glb=readFileSync(process.argv[2]);
const size=glb.readUInt32LE(12);
const model=JSON.parse(glb.subarray(20,20+size));
const mesh=model.meshes[0].primitives[0];
const vec=(...v)=>new Vector3(...v);
function offsets(id,bytes) {
  const a=model.accessors[id], view=model.bufferViews[a.bufferView];
  const start=28+size+(view.byteOffset||0)+(a.byteOffset||0);
  return Array.from({length:a.count},(_,i)=>start+i*(view.byteStride||bytes));
}

// Weld the flat-shaded triangles, rotate the Z-up source to Y-up.
const lookup=new Map(), source=[];
const remap=offsets(mesh.attributes.POSITION,12).map(i=>{
  const p=vec(glb.readFloatLE(i),glb.readFloatLE(i+8),-glb.readFloatLE(i+4));
  const key=p.toArray().map(n=>Math.round(n*1e4)).join();
  if(!lookup.has(key)) lookup.set(key,source.push(p)-1);
  return lookup.get(key);
});
const indices=offsets(mesh.indices,2).map(i=>remap[glb.readUInt16LE(i)]);
if(source.length!==238 || indices.length!==1416 || Math.abs(source[107].y-5.718)>.001)
  throw Error('Expected the uncompressed Objaverse engine GLB for 0bfd0e2b49a348a4b64b20cc8196e3b3');

let faces=[], points=[];
for(let i=0;i<indices.length;i+=3) faces.push(indices.slice(i,i+3));
const bones=[];
function bone(a,b) {
  bones.push([a.toArray(),b.toArray()]);
  return bones.length-1;
}
function vertex(p,j,k=j,w=0) {
  const weights=new Array(14).fill(0);
  weights[j]=1-w;
  weights[k]+=w;
  return [...p.toArray(),...weights];
}
const pelvis=vec(0,-1.51,.36),chest=vec(-.032,-1.017,.516);
const spine=bone(pelvis,chest);
const head=bone(vec(-.05,-.934,.569),vec(-.101,-.733,.737));
// Pitch the spine under the load, bring the chin forward and down.
for(const [i,{x,y,z}] of source.entries()) {
  const a=(y-3.06)/1.51;
  const p=pelvis.clone().lerp(chest,a);
  p.x+=x*.346;
  p.z+=(z-.25)*.34;
  p.y-=(z-.25)*.067;
  const h=vec(-.090+x*.352,-.76+(y-5.29)*.316-(z-.28)*.141,
              .718+(z-.28)*.315+(y-5.29)*.135);
  const w=Math.max(0,Math.min(1,(y-4.76)/.23));
  points.push(vertex(p.lerp(h,w),spine,head,w));
}

for(const s of [-1,1]) {
  const index=i=>{
    if(s===1) return i;
    const p=source[i].clone(); p.x*=-1;
    return source.findIndex(q=>q.distanceTo(p)<.0001);
  };
  const right=s>0;
  const shoulder=vec(-.032+s*.205,-1.006+.021*s,.513-s*.062);
  const elbow=right ? vec(.426,-1.106,.203) : vec(-.547,-1.092,.721);
  const wrist=right ? vec(.549,-.858,-.033) : vec(-.64,-.727,.552);
  const palm=right ? vec(.593,-.762,-.257) : vec(-.677,-.54,.595);
  const upper=bone(shoulder,elbow), fore=bone(elbow,wrist), hand=bone(wrist,palm);
  const hip=vec(s*.098,-1.526,.35-s*.025);
  const knee=vec(.269*s-.028,-1.902+s*.026,.609-s*.094);
  const ankle=vec(.348*s+.018,-2.253+s*.047,.399-s*.153);
  const toe=ankle.clone().add(vec(s*.141,-.083,.169));
  const thigh=bone(hip,knee), shin=bone(knee,ankle), foot=bone(ankle,toe);

  // Preserve the original thigh, calf and shoe profiles along the bent legs.
  for(let i=0;i<source.length;i++) {
    const {x,y,z}=source[i];
    if(x*s<=0 || y>3.2 || Math.abs(x)>1.3) continue;
    const t=(3.06-y)/1.48;
    const u=(1.58-y)/1.25;
    const center=t<1 ? hip.clone().lerp(knee,t) : knee.clone().lerp(ankle,u);
    const dx=Math.abs(x)-(t<1 ? .29+.392*t : .682+.228*u);
    const dz=z-(t<1 ? .30-.09*t : .21-.10*u);
    center.add(vec(s*dx*(y<1.65 ? .49 : .425),.059*dz*Math.min(1,Math.max(-1,(t-1)*4)),.435*dz));
    if(y<.5) {
      const sole=vec((Math.abs(x)-.918)*s*.433,(y-.30)*.431+.030,(z-.10)*.345);
      sole.applyAxisAngle(vec(0,1,0),s*.74);
      points[i]=vertex(sole.add(ankle),foot,shin,Math.max(0,(y-.14)*1.45));
    } else if(y>2.7) {
      points[i]=vertex(center,spine,thigh,.34);
    } else if(y>1.48) {
      points[i]=vertex(center,thigh,shin,y>2?0:.52);
    } else points[i]=vertex(center,shin);
  }
  // Reorient the original arm cross sections into a raised grip. Rotate
  // the outer elbow through the angle bisector to keep its volume.
  const up=elbow.clone().sub(shoulder).normalize();
  const reach=wrist.clone().sub(elbow).normalize();
  const grip=palm.clone().sub(wrist).normalize();
  const bisect=up.clone().add(reach).normalize();
  function ring(ids,p,axis,r,d,j,k=j,w=0,square=false) {
    const u=vec(-s*axis.y,s*axis.x,0).normalize();
    const v=axis.clone().cross(u).multiplyScalar(s).normalize();
    ids.forEach((id,m)=>{
      const a=m*Math.PI/2-(square?Math.PI/4:0);
      const q=p.clone().addScaledVector(u,r*Math.cos(a)).addScaledVector(v,d*Math.sin(a));
      points[index(id)]=vertex(q,j,k,w);
    });
  }
  const lerp=(a,b,n)=>a.clone().lerp(b,n);
  ring([10,19,91,11],shoulder,up,.104,.107,spine,upper,.49);
  ring([18,133,126,127],lerp(shoulder,elbow,.56),up,.081,.079,upper);
  ring([134,130,129,128],elbow,bisect,.101,.072,upper,fore,.5);
  ring([138,132,131,135],lerp(elbow,wrist,.34),reach,.078,.070,fore);
  ring([144,143,137,136],wrist,reach,.059,.050,fore,hand,.50,true);
  ring([147,139,140,148],lerp(wrist,palm,.56),grip,.091,.05,hand,hand,0,true);
  ring([146,142,141,145],palm,grip,.078,.042,hand,hand,0,true);

  // Extrude each thumb out of the inner palm edge. Share the base vertices
  // with the hand so subdivision rounds the web into a single surface.
  let loop=(right?[144,143,139,147]:[144,147,139,143]).map(index);
  faces=faces.filter(face=>!face.every(i=>loop.includes(i)));
  const base=loop.reduce((v,i)=>v.add(vec(...points[i].slice(0,3))),vec()).multiplyScalar(.25);
  for(const [length,r] of [[.059,.68],[.052,.55]]) {
    const next=loop.map(i=>{
      const p=vec(...points[i].slice(0,3)).sub(base).multiplyScalar(r).add(base)
        .add(vec(-s*length,.58*length,.18*length));
      return points.push(vertex(p,hand))-1;
    });
    loop.forEach((a,i)=>{
      const k=(i+1)%4;
      faces.push([a,loop[k],next[k]],[a,next[k],next[i]]);
    });
    loop=next;
    base.add(vec(-s*length,.58*length,.18*length));
  }
  faces.push([loop[0],loop[1],loop[2]],[loop[0],loop[2],loop[3]]);
}

// Loop subdivision of positions and weights, retaining some of the facets.
for(const strength of [.54,.83]) {
  const rings=points.map(()=>new Set()),edges=new Map();
  const edge=(i,j)=>Math.min(i,j)*points.length+Math.max(i,j);
  for(const [a,b,c] of faces) for(const [i,j,k] of [[a,b,c],[b,c,a],[c,a,b]]) {
    rings[i].add(j);
    const id=edge(i,j);
    if(!edges.has(id)) edges.set(id,{i,j,opposite:[]});
    edges.get(id).opposite.push(k);
  }
  const smooth=points.map((p,i)=>{
    const n=rings[i].size,w=strength*(n===3?3/16:3/(8*n));
    return p.map((v,d)=>(1-n*w)*v+w*[...rings[i]].reduce((a,j)=>a+points[j][d],0));
  });
  for(const e of edges.values()) {
    const {i,j,opposite:[a,b]}=e;
    if(e.opposite.length!==2) throw Error('Open edge');
    const w=strength/8;
    e.mid=smooth.push(points[i].map((v,d)=>(.5-w)*(v+points[j][d])+w*(points[a][d]+points[b][d])))-1;
  }
  faces=faces.flatMap(([a,b,c])=>{
    const [i,j,k]=[edge(a,b),edge(b,c),edge(c,a)].map(id=>edges.get(id).mid);
    return [[a,i,k],[i,b,j],[k,j,c],[i,j,k]];
  });
  points=smooth;
}

// Store the bind pose, two strongest bone weights and triangle indices.
const out=Buffer.alloc(4+bones.length*24+points.length*10+faces.length*6);
let offset=out.writeUInt32LE(points.length);
for(const n of bones.flat(2)) offset=out.writeFloatLE(n,offset);
for(const p of points) {
  for(const n of p.slice(0,3)) offset=out.writeInt16LE(Math.round(n*10000),offset);
  const [a,b]=p.slice(3).map((w,i)=>({w,i})).sort((a,b)=>b.w-a.w);
  offset=out.writeUInt8(a.i,offset);
  offset=out.writeUInt8(b.i,offset);
  offset=out.writeUInt16LE(Math.round(65535*b.w/(a.w+b.w)),offset);
}
for(const n of faces.flat()) offset=out.writeUInt16LE(n,offset);
writeFileSync('assets/sculpture/carrier.mesh',out);
