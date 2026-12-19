import * as THREE from './vendor/three.module.js';

const {sin, cos, abs, PI} = Math;
const {lerp, smoothstep} = THREE.MathUtils;
const tau = 2*PI;
export const eyeHeight = 3.76;
export function hemScale(a) {
  return 1+.044*sin(9*a+.3)+.027*sin(14*a-.7)+.016*cos(23*a);
}

// Author the folds and the solid bevels in the same coordinates, in units
// above the sand. Batch the surfaces using a per-vertex finish and shade.
function casting() {
  const points=[], uv=[], detail=[], triangles=[], seams=[];
  function sheet(across, up, finish, sample, loop=false) {
    const base=points.length/3;
    for(let j=0; j<=up; j++) {
      for(let i=0; i<=across; i++) {
        const u=i/across, v=j/up;
        const [x,y,z,shade=1,s=u,t=v]=sample(u,v);
        points.push(x,y,z);
        uv.push(s,t);
        detail.push(finish,shade);
        const k=base+j*(across+1)+i;
        if(i<across && j<up) triangles.push(k,k+1,k+across+1,k+1,k+across+2,k+across+1);
        if(loop && !i) seams.push([k,k+across]);
      }
    }
  }
  // Individual strips leave hard edges between changes in the bevel.
  function bands(across, finish, rows, sample, loop=true) {
    for(let i=1;i<rows.length;i++) {
      sheet(across,1,finish,(u,v)=>sample(u,...rows[i-1+v]),loop);
    }
  }
  function geometry() {
    const mesh=new THREE.BufferGeometry();
    mesh.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    mesh.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    mesh.setAttribute('finish',new THREE.Float32BufferAttribute(detail,2));
    mesh.setIndex(triangles);
    mesh.computeVertexNormals();
    const {normal}=mesh.attributes;
    const a=new THREE.Vector3(), b=new THREE.Vector3();
    for(const [left,right] of seams) {
      a.fromBufferAttribute(normal,left).add(b.fromBufferAttribute(normal,right)).normalize();
      normal.setXYZ(left,a.x,a.y,a.z);
      normal.setXYZ(right,a.x,a.y,a.z);
    }
    return mesh;
  }
  return {sheet,bands,geometry};
}

// The mantle widens below the shoulders. Surface offsets keep the two
// folded ends of the wrap above the grain of the cloth underneath.
function mantle(a,y,lift=0) {
  const h=(3.32-y)/2.7;
  // The fabric curves over the deltoids and continues under the collar.
  const shoulder=smoothstep(y,3.04,3.56);
  const roll=.069*Math.exp(-(((y-3.025)/.33)**2));
  const fold=.024*sin(9*a+.7*h)+.013*sin(15*a-1.4*h)+.009*sin(21*a+h);
  const r=fold*(.28+.72*h)+lift;
  return [
    (.645+.325*h+roll-.23*shoulder+r)*sin(a),
    y,
    (.414+.27*h+.38*roll-.16*shoulder+r)*cos(a)
  ];
}
function bottom(a) {
  return .578+.152*Math.max(0,cos(a))**4+.018*sin(7*a+.34);
}

function vestments(body) {
  // Narrow pleated underdress, buried just far enough for the wind-carved
  // lip of the dune to cut across it even as the whole weight shifts.
  body.sheet(168,20,0,(u,v)=>{
    const a=tau*u;
    const r=hemScale(a);
    const y=lerp(-.09,1.05,v);
    const ao=.74-.58*smoothstep(y,bottom(a)-.34,bottom(a));
    return [.67*r*sin(a),y,.50*r*cos(a),ao];
  },true);
  body.sheet(176,64,1,(u,v)=>{
    const a=tau*(u-.5), y=lerp(bottom(a),3.47-.27*Math.max(0,cos(a))**2,v);
    const edge=abs(abs(a)-(.16+.9*v));
    const shadow=1-.45*(1-smoothstep(edge,.06,.21))-.46*smoothstep(y,2.77,3.2);
    return [...mantle(a,y),shadow,5*u,y/.97];
  },true);
  body.bands(176,0,[[-.135,-.019,.13],[-.012,-.019,.21],[.001,0,.84]],(u,d,dy,ao)=>{
    const a=tau*(u-.5);
    return [...mantle(a,bottom(a)+dy,d),ao];
  });

  // Central woven placket recessed between the two folded sleeves.
  body.sheet(22,42,2,(u,v)=>{
    const y=1.66+1.59*v;
    const a=.42*(u-.5);
    const piping=Math.exp(-(((abs(u-.5)-.44)*40)**2));
    return [...mantle(a,y,.048+.011*piping),.8-.47*smoothstep(y,2.84,3.16),u,v*5.8];
  });
  for(const side of [-1,1]) {
    // A long curved diagonal, continued over the shoulder. The cross
    // section turns under at both selvages and casts a narrow contact line.
    body.sheet(52,84,2,(u,v)=>{
      const s=(u-.5)*side;
      const y=.785+2.59*v+(.16*s-.018)*side*(1-v);
      const span=.59/(.947-.323*v);
      const a=side*(-.079+1.22*v+span*s);
      const edge=smoothstep(abs(s),.446,.50);
      const front=side===-1 ? .082 : .025;
      const lift=(.056+front*(1-smoothstep(v,.24,.68))+.037*cos(PI*s)-.057*edge)
        *(1-smoothstep(y,3.02,3.33));
      const shade=(1-.62*edge)*(1-.48*smoothstep(y,2.85,3.21))*
        (side===1 ? .5+.5*smoothstep(a+.76*v,.11,.4) : 1);
      return [...mantle(a,y,lift),shade,u,.01+4.37*v];
    });
  }
}

// The tips of each overlapping collar plate bend upward in the middle
// to form an open chevron. Its shadow continues around the back.
function gorget(body) {
  for(let i=0;i<4;i++) {
    const ring=(u,v,inset=0,ao=1)=>{
      const a=tau*(u-.5);
      const front=Math.max(cos(a),0);
      const x=sin(a)*(.655-.033*i-.209*v+inset);
      const notch=1-smoothstep(abs(x),.058,.206);
      const y=3.32+.052*i-.406*front**2-.227*Math.min(cos(a),0)**2
            +.121*notch*front + v*(.214+.029*front);
      const z=cos(a)*(.548+.084*front-.021*i-.282*v+inset);
      return [x,y,z,ao,u*4,v*.47];
    };
    body.sheet(160,10,i===0?1:0,(u,v)=>ring(u,v,0,i===3?.99-.19*v:.84-.59*smoothstep(v,0,.55)),true);
    body.bands(160,0,[[-.052,-.064,.18],[-.018,-.064,.35],[.003,-.023,.95],[0,0,1]],
      (u,d,v,ao)=>ring(u,v,d,ao));
    if(i===3) {
      body.bands(160,3,[[0,.02,.74],[.005,.045,1],[0,.07,.9]],(u,d,v,ao)=>ring(u,v,d,ao));
    }
  }
  // The cowl seals the back of the housing to the shoulder plates.
  body.sheet(96,24,0,(u,v)=>{
    const a=tau*u, r=.472-.16*v-.18*v**5;
    return [r*sin(a),3.11+.82*v,(r+.018)*cos(a)-.089-.184*v,.37+.12*sin(a*9+v)];
  },true);
  // The two clasps bend around the projecting lower plates, then
  // return into the wrap. Each row gives height, depth, radius and shade.
  const clasp=[
    [2.662,.417,.013,.35],[2.675,.526,.015,.66],[2.690,.549,.018,.91],
    [2.714,.559,.018,.87],[2.718,.56,.013,.66],[2.935,.635,.013,.92],
    [2.974,.638,.013,.95],[3.096,.588,.013,.91],[3.10,.586,.018,.72],
    [3.13,.57,.018,1],[3.151,.548,.016,.9],[3.165,.45,.013,.34]
  ];
  for(const side of [-1,1]) {
    body.bands(12,3,clasp,(u,y,z,r,shade)=>[
      side*(.216-.024*(y-2.66))+r*sin(tau*u),y,z+r*cos(tau*u),shade
    ]);
  }
}

// The inclined face opening is round at the temples and pinched at
// the jaw. The flats at crown and chin are repeated by the locking rings.
function aperture(a,r,d,ao=1) {
  const h=cos(a);
  const x=.338*sin(a)*(1+.15*h);
  const y=Math.max(-.386,Math.min(.426,.444*h));
  return [x*r,y*r+eyeHeight,.192-.398*y*r+d,ao];
}
function helmet(shell,glass) {
  shell.sheet(96,24,0,(u,v)=>{
    const a=tau*u, t=v*PI*.5;
    return aperture(a,1.11*cos(t),-.455*sin(t)-.035,.74);
  },true);

  // Outer housing, recessed gasket, stepped gold inner bezel.
  const rim=(u,r,d,ao)=>aperture(tau*u,r,d,ao);
  shell.bands(128,0,[[1.09,-.105,.48],[1.135,-.071,.82],[1.135,-.023,.92],
    [1.114,-.011,.4],[1.114,.012,.97],[1.079,.033,1],[1.027,.033,.93],[1.003,.013,.42]],rim);
  shell.bands(128,3,[[1.004,.013,.71],[.992,.027,1],[.975,.027,.74],[.963,.004,.39]],rim);
  shell.bands(128,4,[[.968,.004,.4],[.879,-.077,.22],[.57,-.182,.07],[0,-.238,.03]],rim);
  for(let i=0;i<36;i++) {
    const a=tau*(i+.5)/36;
    if(cos(a)>.38) continue;
    shell.bands(6,3,[[.969,.004,.62],[.903,-.032,.57],[.812,-.094,.4],[.804,-.108,.11]],
      (u,r,d,ao)=>aperture(a+.158*(u-.5),r,d,ao),false);
  }
  // Paired temple catches and the faceted breath valve below the glass.
  for(const side of [-1,1]) {
    for(const angle of [1.04,1.79]) {
      shell.bands(10,0,[[1.14,-.029,.53],[1.14,.043,.87],[1.086,.058,1],[.959,.052,.94],[.95,.018,.49]],
        (u,r,d,ao)=>aperture(angle*side+(u-.5)*.39,r,d,ao),false);
    }
  }
  shell.bands(32,0,[[1.16,-.03,.55],[1.16,.068,.91],[1.06,.085,1],[.917,.056,.96],[.917,-.014,.46]],
    (u,r,d,ao)=>aperture(PI+(u-.5)*.91,r,d,ao),false);
  for(const side of [-1,1]) {
    for(let i=0;i<5;i++) {
      shell.sheet(1,1,4,(u,v)=>aperture(PI+side*(.15+i*.05)+u*.023,.937+.082*v,.064+.017*v,.53));
    }
  }
  // Curved pressure window. The gradient of its surface drives reflection.
  glass.sheet(128,38,0,(u,v)=>{
    const t=v*PI*.5;
    return aperture(tau*u,.986*cos(t),.013+.363*sin(t));
  },true);
}

export function navigatorModel() {
  const body=casting(), glass=casting();
  vestments(body);
  gorget(body);
  helmet(body,glass);
  return {body:body.geometry(), glass:glass.geometry()};
}
