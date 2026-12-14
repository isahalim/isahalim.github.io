// The relief and mineral bed are shaded once at display resolution. The
// translucent dust, drifting grains and light on the ground animate above it.
const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 v=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  uv=vec2(v.x,1.-v.y);
  gl_Position=vec4(v*2.-1.,0.,1.);
}`;

const common = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D field;
uniform vec2 pixels;
uniform float aspect;

float g(float x) {return exp(-x*x);}
float n(vec2 p) {
  vec2 f=fract(p);
  return textureLod(field,(floor(p)+f*f*(3.-2.*f)+.5)/512.,0.).r-.5;
}
float fBm(vec2 p) {
  return n(p)*.53+n(p*2.11+7.)*.27+n(p*4.32)*.14+n(p*8.83)*.06;
}
float softness() {return 1./pixels.y;}
float mobile() {return aspect<.8?1.:0.;}
vec2 root() {return mix(vec2(.81,.436),vec2(.72,.364),mobile());}
// Recede faster vertically on narrow displays, preserving room for the
// branches and lettering. All contours use the same projected coordinates.
vec2 terrainUV() {
  vec2 p=uv;
  p.y+=mobile()*(.070*(1.-smoothstep(.43,.89,p.y)));
  p.x=mix(p.x,.311+.667*p.x,mobile());
  return p;
}
// Each row is the silhouette of a sheet of sand projected by the Blender
// camera. Filtering high and low bytes together retains subpixel precision.
uniform sampler2D crests;
float crest(float x,int i) {
  return dot(textureLod(crests,vec2(x,(float(i)+.5)/4.),0.).rg,vec2(1.,256.)/257.);
}

`;

const relief = common+`
vec3 star(vec2 p,float size,float probability,float radius) {
  vec2 c=p*size;
  vec3 s=texelFetch(field,ivec2(floor(c))&511,0).rgb;
  if(s.z>probability) return vec3(0.);
  vec2 v=fract(c)-.10-.80*s.xy;
  float r=length(v)/size/max(.51*softness(),radius);
  float glow=g(r)+.105*g(r*.34);
  if(size<20.) glow+=.054*g(.125*r);
  return mix(vec3(.39,.65,1.),vec3(1.,.94,.82),s.y)*glow*(1.-.79*s.z/probability);
}
vec3 night(vec2 p) {
  vec2 view=vec2(p.x*aspect,p.y);
  float halo=g((p.x-root().x)*1.6)*g((p.y-root().y)*3.);
  float mist=fBm(5.*view)+.31*fBm(24.*view);
  vec3 sky=vec3(.005,.012,.036)+vec3(.023,.056,.112)*smoothstep(0.,.38,p.y);
  sky+=vec3(.013,.079,.122)*halo+vec3(.054,.099,.126)*(mist+.3);
  sky+=star(view,156.,.14,.00023)*.42+star(view,65.,.23,.00046)*.83+
       star(view,15.,.12,.00093)*1.2;
  return sky;
}
// The Cycles render contains just the dunes, with the sky left transparent.
// Amber directional light and cool spill from the tree are baked into it.
uniform sampler2D plate;
uniform bool photo;
// Two frequencies of eroded furrows. Varying phase and broad gaps break
// the ridges into short, branching fronts. Resolve only visible detail.
float furrows(vec2 s, float period) {
  vec2 w=s*vec2(13.,period);
  float h=.69*n(w)+.31*n(w*vec2(2.8,1.43)+7.);
  float grad=abs(h+.05)-abs(.69*n(w+vec2(0.,.26))+.31*n(w*vec2(2.8,1.43)+vec2(7.,7.37))+.05);
  return grad*(1.-smoothstep(.55,1.3,period/pixels.y));
}

void main(){
  vec2 p=terrainUV();
  p.y+=.00086*fBm(p*vec2(140.,42.))+.0015*fBm(p*vec2(42.,11.));
  float horizon=p.y-min(crest(p.x,0),crest(p.x,1));
  vec4 ground=texture(plate,photo ? vec2(p.x,(p.y-.094)/.906):p);
  // The source sky transitions through the same silhouette as Cycles.
  if (photo) ground.a=smoothstep(-.137,-.004,horizon);
  vec3 sky=night(uv);
  vec2 q=uv-root();
  float blue=g(q.x*2.55)*g(q.y*5.6);
  float foreground=smoothstep(.54,.86,p.y);
  float far=1.-smoothstep(.36,.64,p.y);
  float down=0.,layer=0.,powder=0.,veil=0.;
  float haze=fBm(p*vec2(6.,18.))+.4*fBm(p*vec2(25.,47.));
  float air=.066+.042*haze;
  // An intervening dune blocks the air behind it. Dust just above the
  // next nearer crest still catches the grazing light.
  for(int i=0;i<4;i++){
    float d=p.y-crest(p.x,i);
    float edge=smoothstep(-.001,.001,d);
    float depth=float(i)/3.;
    down=mix(down,d,edge);
    layer=mix(layer,depth,edge);
    float trail=fBm(vec2(p.x*12.,(p.y-.67*d)*73.)+float(i)*3.);
    float exposure=.64+.68*trail+.31*haze;
    float mist=g(d/(air*(1.1-.54*depth)));
    float rim=g(d/(.009+.008*trail));
    powder=powder*(1.-edge)+exposure*(mist*.51+rim*.61);
    veil=veil*(1.-edge)+exposure*(mist*(1.-.78*edge)+rim*.29)*(1.-.71*depth);
  }

  float scatter=g(horizon*6.9)*(.87+.39*haze);
  float amber=g((p.x-.09)*2.45);
  sky*=1.-.83*scatter;
  sky+=vec3(.69,.50,.392)*scatter*(.53+.58*amber);
  sky+=vec3(.12,.067,.045)*smoothstep(.12,.42,p.y);
  vec3 c=ground.rgb;
  if (photo) {
    c*=mix(vec3(.63,.65,.72),vec3(1.),smoothstep(-.14,.21,horizon));
    c+=vec3(.044,.093,.15)*blue;
  } else {
    // The airborne veil diffuses more light from distant surfaces.
    vec4 blurred=textureLod(plate,p,4.7);
    vec3 bounce=blurred.rgb/max(.05,blurred.a);
    c=mix(c,bounce,far*.36);
    c=c*vec3(.83,.79,.81)+vec3(.038,.032,.054);
    // Dust settling into the saddle reduces the contrast of the knife
    // edge at its foot, leaving only the summit sharply silhouetted.
    float high=1.-smoothstep(.34,.65,layer);
    float lee=smoothstep(.31,.548,p.y);
    c=mix(c,vec3(.79,.59,.46),high*(.23+.44*lee+.1*haze));
    c+=vec3(.043,.039,.036)*far;
    c+=vec3(.137,.089,.058)*g((p.y-.59)*5.)*g((p.x-.16)*3.);
    c+=vec3(.077,.036,.012)*g((p.x-.24)*4.)*smoothstep(.55,.82,p.y);
    c*=1.-.28*smoothstep(.31,.91,p.x)*smoothstep(.59,.85,p.y);
  }
  // Grazing amber light across the carving and cool spill from the roots.
  vec2 cut=uv-mix(vec2(.17,.8),vec2(.30,.808),mobile());
  c+=vec3(.223,.156,.094)*g(cut.y*5.3)*g(cut.x*mix(3.6,2.3,mobile()));
  c+=vec3(.015,.055,.105)*blue;
  c+=vec3(.035,.09,.12)*g(q.x*6.7)*g(q.y*23.);

  // Local wind coordinates curve with each face. Variable compression
  // near the crest foreshortens lines as they turn away from the viewer.
  float drift=.019*fBm(p*vec2(5.,4.)+layer*10.)+.0027*n(p*vec2(37.,17.));
  vec2 sandUV=vec2(p.x, mix(p.y,down,.77)-.038*p.x+drift);
  sandUV.y+=.024*(1.-exp(-down*26.));
  float deposits=smoothstep(-.16,.26,fBm(p*vec2(9.,14.)+12.*layer));
  float swept=fBm(sandUV*vec2(10.,164.))+.57*fBm(sandUV*vec2(29.,492.));
  float scratches=furrows(sandUV,238.)+.81*furrows(sandUV,477.);
  float salt=smoothstep(.19,.38,n(sandUV*vec2(38.,256.)));
  float exposure=.35+.65*layer;
  float lift=(.074*swept+.108*scratches)*(.13+1.04*deposits);
  lift-=.032*salt*smoothstep(.14,.31,n(sandUV*vec2(28.,76.)));
  c+=vec3(1.,.87,.71)*exposure*lift*(photo ? .6:1.);
  vec3 mineral=texelFetch(field,ivec2(gl_FragCoord.xy)&511,0).rgb;
  vec2 coord=vec2(uv.x*aspect,uv.y);
  float grain=dot(mineral-.5,vec3(.55,.24,.21));
  float coarse=n(coord*504.)*.35+n(coord*228.)*.14;
  float quartz=smoothstep(.982,.999,mineral.g);
  float mica=smoothstep(.967,.998,mineral.r);
  float grit=.021+.057*foreground;
  c+=(vec3(1.,.92,.80)*(grain+coarse)+.52*quartz-.42*mica)*grit;
  c*=1.-.14*smoothstep(.36,.72,length(uv-.5));

  vec3 bed=mix(sky,c,ground.a);
  float depthHaze=ground.a*(1.-layer)*(photo ? .048 : .217+.14*haze);
  float valley=g((p.y-crest(p.x,2))*18.)*g((p.x-.32)*4.);
  if (!photo) bed=mix(bed,vec3(.81,.623,.48),valley*(.24+.38*haze));
  vec3 dust=mix(vec3(1.,.72,.50),vec3(.64,.82,.99),blue);
  bed=mix(bed,dust,clamp(depthHaze+(photo ? .12:.24)*veil,0.,.65));
  float windMask=powder*(photo ? .49:.59)+(.04+.083*foreground)*ground.a;
  color=vec4(bed,windMask);
}`;
const wind = common+`
uniform sampler2D bed;
uniform float time, gust, direction, drift, trail, idleMist;

// The thin veil aloft lags behind the low, denser packets. Attenuate
// the dune behind each layer, with cooler scattered light by the tree.
vec3 plume(vec3 c, vec3 tint, float depth, float phase, float dir, float opacity) {
  float front=.5+dir*1.48*(phase-.5);
  float along=uv.x+.21*depth-front;
  vec2 flow=vec2(dir*along,depth);
  vec2 air=flow+vec2(.24*phase,.041*phase);
  float roll=fBm(air*vec2(4.,19.)+time*.07);
  float veil=g((air.x+.12*roll)*3.8)*g((air.y+.019*roll)*5.8);
  float haze=max(0.,.48+1.45*roll+.42*n(air*vec2(13.,49.)));
  // Clusters shear apart with height, leaving pockets of clear air.
  vec2 q=flow+vec2(.076*phase+.15*depth,.017*roll);
  float clump=n(q*vec2(6.,30.)+time*.13)+.52*n(q*vec2(17.,62.));
  float patchiness=smoothstep(-.23,.37,clump+.48*roll);
  float low=g((q.x+.11*roll)*5.1)*g(q.y*6.3);
  float strip=q.y+.007*clump+.004*phase;
  float dust=n(vec2(q.x*12.,strip*117.))+.43*n(vec2(q.x*26.,strip*319.));
  float pockets=low*(.09+1.15*patchiness)*max(0.,.64+.78*dust);
  float fade=opacity*smoothstep(0.,.13,phase)*(1.-smoothstep(.82,1.,phase));
  vec3 sand=tint*(.75+.19*c.r);
  c=mix(c,sand,1.-exp(-fade*(.58*veil*haze+.87*pockets)));
  float grains=textureLod(field,vec2(q.x*1.76,strip*3.11),0.).r;
  return c+tint*fade*low*(.035+.58*patchiness)*smoothstep(.80,1.,grains);
}
void main() {
  vec4 surface=texelFetch(bed,ivec2(gl_FragCoord.xy),0);
  vec2 p=terrainUV();
  vec3 c=surface.rgb;
  if(surface.a>0.){
    // Move noise in coordinates attached to the visible slip face. Just
    // above a crest the airborne grains already follow that nearer ridge.
    float nearRidge=crest(p.x,3);
    float ridge=nearRidge;
    if (p.y<nearRidge-.004) {
      ridge=min(crest(p.x,0),crest(p.x,1));
      for (int i=1;i<=3;i++) {
        float next=crest(p.x,i);
        ridge=mix(ridge,next,smoothstep(-.033,-.004,p.y-next));
      }
    }
    float contour=p.y-.78*(ridge-.555);
    vec2 travel=vec2(uv.x*aspect-drift*.049,contour);
    float breeze=n(travel*vec2(3.1,17.))+.5*n(travel*vec2(7.2,56.));
    float loft=contour+.023*breeze+.008*n(travel*vec2(13.,26.)-vec2(time*.22,time*.28));
    float cloud=n(vec2(travel.x*14.,loft*53.))+.41*n(vec2(travel.x*32.,loft*121.));
    // Dissolve the crest into an elevated, slow moving layer of mist.
    // Faster sand underneath is carried in broken, wind-stretched tufts.
    vec2 high=vec2(uv.x*aspect-drift*.028,loft+.018);
    float vapor=n(high*vec2(4.7,22.))+.48*n(high*vec2(10.,43.)+time*.07);
    float haze=surface.a*smoothstep(-.43,.46,vapor+.3*breeze);
    vec2 low=vec2(uv.x*aspect-drift*.098,loft);
    float patchiness=smoothstep(-.13,.43,breeze+.66*cloud+.52*n(low*vec2(8.,41.)));
    float streaks=n(low*vec2(23.,234.));
    float density=surface.a*(.11+1.36*patchiness)*max(0.,.57+cloud+.39*streaks);
    vec2 rootDist=uv-root();
    float glow=g(rootDist.x*5.)*g(rootDist.y*12.);
    vec3 tint=mix(vec3(1.,.76,.55),vec3(.66,.86,1.),glow);
    c=mix(c,tint,1.-exp(-idleMist*(.49*haze+.87*density)));
    float sparks=textureLod(field,low*vec2(1.48,3.11),0.).g;
    c+=idleMist*tint*smoothstep(.87,1.,sparks)*surface.a*(.024+.58*patchiness);
    if (gust<1. && (gust>0. || trail>0.)) {
      // Same projected erosion front as the inscription on the near dune.
      float depth=uv.y-.74*(nearRidge-.555)-.745;
      float ground=smoothstep(-.013,.04,p.y-nearRidge);
      if (trail>0. && gust<.2)
        c=plume(c,tint,depth,trail+.26*gust,-direction,ground*(1.-smoothstep(0.,.2,gust)));
      c=plume(c,tint,depth,gust,direction,ground);
    }
    c+=vec3(.057,.105,.13)*glow*(.56+.42*sin(time*1.4));
  }
  color=vec4(c,1.);
}`;

let profilesPromise;
export function loadProfiles() {
  // Also used for the local tangent and surface normal under the inscription.
  return profilesPromise ??= fetch(new URL('./assets/scene/crests.bin?v=22',import.meta.url))
    .then(r => r.arrayBuffer()).then(data => {
      if (data.byteLength !== 1024*4*2) throw new Error('Invalid crest data');
      return data;
    });
}

export async function createLandscape(canvas) {
  const dunes = new Image();
  const {terrain,mist}=document.documentElement.dataset;
  const photo=terrain==='photo';
  dunes.src = new URL(photo?'./assets/scene/dune-reference.webp?v=22':'./assets/scene/plate.webp?v=22',import.meta.url).href;
  const [profiles] = await Promise.all([loadProfiles(), dunes.decode()]);
  const gl=canvas.getContext('webgl2',{alpha:false,depth:false,antialias:false});
  if (!gl) throw new Error('Landscape requires WebGL2');
  function program(fragment) {
    const handle=gl.createProgram();
    for (const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,src);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(handle,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(handle));
    return handle;
  }
  const base=program(relief),air=program(wind);
  const tex=gl.createTexture();
  const data=new Uint8Array(512*512*3);
  let seed=731;
  for(let i=0;i<data.length;i++){
    seed=Math.imul(seed,1664525)+1013904223;
    data[i]=seed>>>24;
  }
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,512,512,0,gl.RGB,gl.UNSIGNED_BYTE,data);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,dunes);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.useProgram(base);
  gl.uniform1i(gl.getUniformLocation(base,'plate'),2);
  gl.uniform1i(gl.getUniformLocation(base,'photo'),photo?1:0);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,1024,4,0,gl.RG,gl.UNSIGNED_BYTE,new Uint8Array(profiles));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.uniform1i(gl.getUniformLocation(base,'crests'),3);
  const bed=gl.createTexture();
  const fbo=gl.createFramebuffer();
  const clock=gl.getUniformLocation(air,'time');
  const windFront=gl.getUniformLocation(air,'gust');
  const windDirection=gl.getUniformLocation(air,'direction');
  const windDrift=gl.getUniformLocation(air,'drift');
  const windTrail=gl.getUniformLocation(air,'trail');
  gl.useProgram(air);
  gl.uniform1f(gl.getUniformLocation(air,'idleMist'),mist==='high' ? 1 : .56);
  gl.uniform1i(gl.getUniformLocation(air,'bed'),1);
  gl.uniform1i(gl.getUniformLocation(air,'crests'),3);
  let last=-1;
  return {
    resize(w,h,dpr) {
      const scale=Math.min(dpr,Math.sqrt(3840*2160/(w*h)));
      const width=Math.round(w*scale),height=Math.round(h*scale);
      canvas.width=width;
      canvas.height=height;
      gl.viewport(0,0,width,height);
      for (const shader of [air,base]){
        gl.useProgram(shader);
        gl.uniform2f(gl.getUniformLocation(shader,'pixels'),width,height);
        gl.uniform1f(gl.getUniformLocation(shader,'aspect'),w/h);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,bed);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,bed,0);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.useProgram(air);
      last=-1;
    },
    render(time,progress,x,y,cue) {
      if (!cue?.gust && time>last && time-last<.031) return;
      gl.uniform1f(clock,time);
      gl.uniform1f(windFront,cue?.gust ?? 0);
      gl.uniform1f(windDirection,cue?.direction ?? -1);
      gl.uniform1f(windDrift,cue?.drift ?? -time);
      gl.uniform1f(windTrail,cue?.trail ?? 0);
      gl.drawArrays(gl.TRIANGLES,0,3);
      last=time;
    }
  };
}
