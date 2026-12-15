import { loadProfiles } from './landscape.js?v=25';

// Centerlines in each glyph's ink bounds. Each pair is x,y on a 0–9
// grid. Spaces lift the tool. These control timing only, the actual edges
// still come from the portfolio font.
const loop='925012042759879592';
const strokes={
  A:'094099 2676', B:'0009 0070927404 0474957909', C:'91501104275998',
  D:'0009 005092968909', E:'90000999 0474', F:'900009 0474', G:'915011042759989554',
  H:'0009 9099 0494', I:'5059', L:'000999', M:'0900469099', N:'09009990',
  O:loop, S:'915011032446977909', U:'00062959799690', V:'004990',
  W:'0029457990',
  a:loop+' 9099', b:'0009 0694967909', c:'91501104275998', d:loop+' 9099',
  e:'059492501103275998', f:'903119 0494', g:'9150110326599691 90977919',
  h:'0009 0624539599', i:'5359 5050', l:'5059', m:'0009 03304249 43709299',
  n:'0009 0311509299', o:loop, p:'0009 0071927606', q:loop+' 9099', r:'0009 04115090',
  '@':'656334255665637583501103275998',
  s:'915011032446977909', t:'50576999 0393', u:'00062959799690 9099',
  v:'004990', w:'0029457990', y:'0046 9039', z:'00900999',
  '0':loop,'2':'015091930999','3':'0050915404 5485976909','4':'800696 8089',
  '5':'90000464967909','6':'9131040949979414','-':'0595','.':'4555'
};

// Follow the same near ridge as the landscape shader. Resolve the broad
// tilt in CSS and the residual bend and foreshortening per letter.
function projectDune(canvas, profile, width) {
  const story=canvas.parentElement || document.querySelector('.story');
  const bounds=story.getBoundingClientRect();
  const center=(bounds.left+bounds.right)*.5/innerWidth;
  const span=width/innerWidth;
  const portrait=innerWidth/innerHeight<.8;
  function ridge(u) {
    const x=center+span*(u-.5);
    const sample=Math.min(1022.999,Math.max(0,(portrait ? .311+.667*x:x)*1024-.5));
    const i=Math.floor(sample);
    return (profile[i]+(profile[i+1]-profile[i])*(sample-i))/65535;
  }
  // The foreground is flatter than the ridge, especially in portrait.
  const factor=Math.min(.68*innerHeight/width,.29/span);
  const slope=(ridge(1)-ridge(0))*factor;
  const angle=Math.atan(slope);
  story.style.setProperty('--slope',angle+'rad');
  const bend=Array.from({length:65},(_,i)=>{
    const u=i/64;
    return ((ridge(u)-ridge(.5))*factor-slope*(u-.5))*1000;
  });
  const ridges=Array.from({length:65},(_,i)=>ridge(i/64));
  return {center,span,slope,bend,ridges,vertical:width/innerHeight,top:(bounds.top+bounds.bottom)*.5/innerHeight};
}

// Each inscription is a small height field. The transparent relief lets the
// changing light and grain of the dune show through the cut and its banks.
function makeRelief({date,company,lines,role,words}, width, height, surface) {
  const tile = typeof document==='undefined' ? new OffscreenCanvas(width,height) : document.createElement('canvas');
  tile.width = width;
  tile.height = height;
  const ctx = tile.getContext('2d', {willReadFrequently:true});
  const scale = width/1000;
  // Keep the marks unique to the inscription and stable on resize.
  let state = 93672;
  for(const letter of role) state = Math.imul(state ^ letter.charCodeAt(0),16777619) >>> 0;
  const random = () => (state = Math.imul(state,1664525)+1013904223 >>> 0)/4294967296;
  ctx.scale(scale,scale);
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.lineJoin = 'round';
  // Stamp a time along the trajectory of the tool in device pixels.
  const arrival=new Float32Array(width*height);
  const travel=new Float32Array(width*height).fill(Infinity);
  function trace(letter,start,duration,dotLift) {
    const box=ctx.measureText(letter);
    const transform=ctx.getTransform();
    const segments=[];
    let total=0;
    for(const path of (strokes[letter] || '005499').split(' ')) {
      let last;
      for(let i=0;i<path.length;i+=2){
        const u=Number(path[i])/9,v=Number(path[i+1])/9;
        const x=box.actualBoundingBoxRight*u-box.actualBoundingBoxLeft*(1-u);
        const y=box.actualBoundingBoxDescent*v-box.actualBoundingBoxAscent*(1-v)-(v===0 ? dotLift : 0);
        const point=transform.transformPoint({x,y});
        if(last) {
          const length=Math.max(1,Math.ceil(Math.hypot(point.x-last.x,point.y-last.y)));
          segments.push({last,point,length});
          total+=length;
        }
        last=point;
      }
    }
    let done=0;
    for(const {last,point,length} of segments){
      for(let j=0;j<=length;j++) {
        const x=Math.round(last.x+(point.x-last.x)*j/length);
        const y=Math.round(last.y+(point.y-last.y)*j/length);
        const i=x+y*width;
        if(travel[i]===0) continue;
        travel[i]=0;
        arrival[i]=start+duration*(done+j)/total;
      }
      done+=length;
    }
  }
  function curve(x) {
    const t=Math.min(63.999,Math.max(0,x*.064));
    const i=Math.floor(t);
    return surface.bend[i]+(surface.bend[i+1]-surface.bend[i])*(t-i);
  }
  function cutLine(text,size,y,tilt,x,begin,end) {
    const start=random()*6.28;
    ctx.save();
    ctx.font = size+'px Camaufalge';
    // Leave irregular gaps where the hand lifts between letters. Make
    // word breaks wider than even the largest gap within a word.
    const advance = Array.from(text, char => {
      const gap = char===' ' ? .39 : (size<80 ? .116 : .16)+.19*random();
      return ctx.measureText(char).width + size*gap;
    });
    const lineWidth=advance.reduce((a,b)=>a+b,0);
    const fit = Math.min(1,(953-x)/lineWidth);
    ctx.translate(x,y);
    ctx.rotate(tilt);
    ctx.scale(fit,Math.max(.765,fit*.91));
    let walked=0;
    for (let i=0; i<text.length; i++) {
      ctx.save();
      // A shallow arc follows the slope. The tool wanders and pitches
      // on each stroke, occasionally pushing deeper into a soft patch.
      const bend=Math.sin(start+walked*.008);
      const lean=Math.cos(start+walked*.008);
      const pressure=.91+.21*bend+.38*(random()-.5);
      ctx.lineWidth = (size<80 ? 2.64 : 1.8)+size*.053*pressure;
      if(text[i]==='@') ctx.lineWidth*=.56;
      const wander = size<80 ? .175 : .216;
      const u=x+walked*fit;
      const tangent=(curve(u+12)-curve(u-12))/24;
      ctx.translate(0,curve(u)+bend*9.3+(random()-.5)*size*wander);
      ctx.rotate(tangent+lean*.071+(random()-.5)*.312);
      ctx.transform(.925+random()*.127,0,(random()-.5)*.132,.87+random()*.22,0,0);
      ctx.scale(1,1-.34*tangent+.075*(y/480-.5));
      const liftDot=text[i]==='i' && (text===company || text.startsWith('Validator',i-3));
      const dotLift=liftDot ? size*(text===company ? .23 : .18) : 0;
      if(text[i]!==' ') trace(text[i],begin+(end-begin)*walked/lineWidth,
        (end-begin)*.97*advance[i]/lineWidth,dotLift);
      if(dotLift) {
        // The thick sand tool closes the font's small gap. Draw the stem
        // separately and use the matching round period for the lifted dot.
        const stem=ctx.measureText('i').actualBoundingBoxRight;
        ctx.fillRect(0,-size*.47,stem,size*.47);
        ctx.strokeRect(0,-size*.47,stem,size*.47);
        ctx.fillText('.',0,-size*.535-dotLift);
        ctx.strokeText('.',0,-size*.535-dotLift);
      } else {
        ctx.fillText(text[i],0,0);
        ctx.strokeText(text[i],0,0);
      }
      ctx.restore();
      walked+=advance[i];
      ctx.translate(advance[i],0);
    }
    ctx.restore();
    return lineWidth*fit;
  }
  const two = lines.length>1;
  const tilt=-.052+random()*.105, dateX=103+random()*78;
  const dateWidth=cutLine(date,54,two||words?80:115,tilt,dateX,0,company ? .042 : .135);
  let link;
  if(company) {
    // Keep the name and tagline's hand-drawn offsets unchanged.
    const seed=state;
    const x=dateX+dateWidth+24;
    const y=80+(x-dateX)*Math.sin(tilt);
    const span=cutLine(company,54,y,tilt,x,.046,.135);
    link={x,y:y+curve(x+span/2)+span*Math.sin(tilt)/2-16,span};
    state=seed;
  }
  const start=.145;
  const span=((two ? .662 : words ? .445 : .59)-start)/lines.length;
  lines.forEach((line,i)=>cutLine(line,two?104:134,(two?200:words?221:268)+i*109,
    i?-.032:.016,43+random()*31+i*48,start+i*span,start+(i+1)*span-.008));
  if(words) {
    cutLine(role,61,316,-.024,65,.456,.724);
    cutLine(words,55,411,-.017,91,.734,.993);
  } else cutLine(role,59,two?411:386,-.041+random()*.048,66+random()*56,two ? .675 : .604,.993);
  ctx.resetTransform();

  const pixels = ctx.getImageData(0,0,width,height);
  const mask = pixels.data;
  const length = width*height;
  const top=(two||words?98:159)*scale*width, bottom=(two?355:words?257:316)*scale*width;
  // Signed distance to the pen path's edge in design units. Two chamfer
  // passes retain tight counters and distinguish thin cuts from broad ones.
  const distance = new Float32Array(length);
  for(let i=0;i<length;i++) {
    const coverage=mask[i*4+3];
    distance[i]=coverage===0||coverage===255 ? 30*scale : Math.abs(coverage/255-.5);
  }
  function near(inside,k,step) { return inside===(mask[4*k+3]>127)?distance[k]+step:step*.5; }
  function extend(i,j,d) {
    if(travel[j]+d<travel[i]){
      travel[i]=travel[j]+d;
      arrival[i]=arrival[j];
    }
  }
  // Propagate the closest stroke's time out to the walls and loose grains
  // in the same two passes used for distance to the outline.
  for(const dir of [1,-1]) {
    const row=width*dir;
    for(let j=width+1;j<length-width-1;j++){
      const i=dir===1?j:length-j-1;
      extend(i,i-dir,1);
      extend(i,i-row,1);
      extend(i,i-row-dir,1.414);
      extend(i,i-row+dir,1.414);
      const inside=mask[4*i+3]>127;
      distance[i]=Math.min(distance[i],near(inside,i-dir,1),near(inside,i-row,1),
                           near(inside,i-dir-row,1.414),near(inside,i+dir-row,1.414));
    }
  }
  // Fractured edges and piles of grains form a continuous height field.
  const noise=Float32Array.from({length:65536},()=>random()-.5);
  const sample=(x,y)=>noise[(x&255)+((y&255)<<8)];
  function grit(x,y) {
    const a=Math.floor(x),b=Math.floor(y);
    const u=x-a,v=y-b;
    return (1-v)*((1-u)*sample(a,b)+u*sample(a+1,b))+
           v*((1-u)*sample(a,b+1)+u*sample(a+1,b+1));
  }
  const field=new Float32Array(length);
  const grains=new Float32Array(length);
  const signed=new Float32Array(length);
  for(let i=0;i<length;i++) {
    if(distance[i]>29*scale) continue;
    const x=(i%width)/scale,y=Math.floor(i/width)/scale;
    const chip=grit(x*.39,y*.39), clod=grit(x*.11,y*.11), individual=random()-.5;
    const small=i<top || i>bottom;
    // The downhill lip erodes; clumps lodge in the cut and spill
    // beyond the lower wall. Wider strokes attract more loose sand.
    const packed=grit(x*.017,y*.024);
    const downhill=grit(x*.006,(y+.17*x)*.031);
    const rough=2.4*chip+3.4*clod+1.18*individual+2.6*packed;
    const edge=(mask[i*4+3]>127 ? 1:-1)*distance[i]/scale+rough*(small ? .56 : 1);
    const pressure=Math.min(1.63,Math.max(small ? .92 : .60,1.22-.32*x/1000+.91*packed+.86*downhill));
    signed[i]=edge;
    const depth=Math.min(10,Math.max(0,edge+.75))*pressure;
    const bank=Math.max(0,1-Math.abs(edge+2.6)/(7.4+3.6*packed));
    const loose=bank*bank*(1.85+3.25*clod+2.5*chip+1.66*individual);
    const spill=Math.max(0,1-Math.abs(edge+7)/20);
    const gravel=spill*Math.max(0,chip+.69*clod+individual*.69+.34*downhill-.28)*4.35;
    const crumbs=individual>.412 && clod>.06 && edge<-6 ? spill*1.9 : 0;
    field[i]=(loose*pressure+gravel+crumbs)*(small ? .44 : .92)-depth*(1.06+.19*clod)+.24*individual;
    grains[i]=.65*individual+.35*chip;
  }
  mask.fill(0);
  const flecks=[], samples=[], release=[], clearAt=[], pockets=[];
  const ridge=Float32Array.from({length:width},(_,x)=>{
    const n=x*64/width, i=Math.floor(n);
    return surface.ridges[i]+(n-i)*(surface.ridges[i+1]-surface.ridges[i]);
  });
  const slopes=Float32Array.from({length:width},(_,x)=>
    surface.slope+(curve(x/scale+12)-curve(x/scale-12))/24);
  const step=Math.max(1,Math.round(scale*1.15));
  const reach=Math.ceil(13*scale)*width;
  const rays=[1.5,3,5,8,12,17].map(r=>[Math.round(.85*r*scale)-width*Math.round(.53*r*scale),r]);
  for(let i=reach;i<length-reach;i++) {
    if(distance[i]>27*scale) continue;
    const z=field[i],edge=signed[i],grain=grains[i];
    // Trace up the light vector toward the tree. Expelled grains shade the
    // sand behind them, including outside the actual silhouette of a letter.
    let horizon=0;
    for(const [offset,r] of rays) horizon=Math.max(horizon,(field[i+offset]-z)/r);
    const tx=(field[i+step]-field[i-step])*scale/(2*step);
    const ty=(field[i+step*width]-field[i-step*width])*scale/(2*step);
    // Perturb the local dune normal by the bevel gradient. Subtract the
    // uncut surface response so highlights blend into the ground.
    const slope=slopes[i%width];
    const bankY=.12-.15*i/length;
    const base=(.66-.85*slope+.53*bankY)/Math.hypot(1,slope,bankY);
    const diffuse=(.66-.85*(tx+slope)+.53*(ty+bankY))/Math.hypot(1,tx+slope,ty+bankY);
    const sun=Math.max(0,Math.min(1,(.96-horizon)*2.25));
    const shelter=Math.max(0,Math.min(1,-z*.16));
    const thickness=Math.max(0,Math.min(1,(edge+25)/19));
    const small=i<top || i>bottom;
    const occlusion=Math.min(1,Math.max(0,edge+.7))*(.68+.48*shelter);
    const light=(Math.max(0,diffuse)*sun-base)*.86-.21*shelter+.13*grain
      -occlusion*(small ? .285 : .088);
    const highlight=light>0;
    mask[4*i]=highlight?255:42;
    mask[4*i+1]=highlight?230:23;
    mask[4*i+2]=highlight?179:14;
    mask[4*i+3]=Math.abs(light)*(highlight?390:289)*thickness;
    if(!mask[i*4+3]) continue;
    const x=i%width, y=Math.floor(i/width);
    const t=Math.min(.996,arrival[i]+.00019*travel[i]/scale);
    const dx=x/width-.5,dy=(y-height*.5)/width;
    const sx=surface.center+surface.span*(dx-.1*dy);
    const sy=surface.top+surface.vertical*(dy+surface.slope*dx);
    const depth=sy-.74*(ridge[x]-.555)-.745;
    const gustX=sx+.21*depth+.065*grit(x/scale*.009,y/scale*.033)+.027*grain;
    // Symmetric margins match the two travel directions in landscape.js.
    const erase=(1.24-gustX)/1.48;
    clearAt.push(erase);
    // Correlated patches of displaced sand fill the hollows at different rates.
    const patch=grit(x/scale*.008,(y+.12*x)/scale*.024);
    const crumbles=grit(x/scale*.046,y/scale*.071);
    pockets.push(Math.max(.10,Math.min(.9,.5+.62*patch+.28*crumbles+.15*grain)));
    samples.push(i);
    release.push(t);
    if(edge>0 && random()<.047) flecks.push([x,y,random(),random(),t,erase,pockets[pockets.length-1]]);
  }
  return {pixels,link,flecks,pockets:Float32Array.from(pockets),clearAt:Float32Array.from(clearAt),samples:Uint32Array.from(samples),release:Float32Array.from(release)};
}

function prepare({pixels,link,flecks,samples,release,clearAt,pockets}) {
  const mask=pixels.data;
  const original = new Uint8ClampedArray(mask);
  let last=1, lastLeft=0, lastRight=0;
  let lastWear=0;
  function expose(written,left,right,wear) {
    // Only re-shade new strokes and the grains in the moving gust.
    const start=Math.min(written,last)-.003, end=Math.max(written,last)+.003;
    const low=Math.min(left,lastLeft)-.085, high=Math.max(left,lastLeft)+.085;
    const lowR=Math.min(right,lastRight)-.085, highR=Math.max(right,lastRight)+.085;
    for (let n=0; n<samples.length; n++) {
      const at=release[n], erosion=clearAt[n];
      if ((at<start || at>end) && (left===lastLeft || erosion<low || erosion>high)
          && wear===lastWear && (right===lastRight || 1-erosion<lowR || 1-erosion>highR)) continue;
      const i=samples[n]*4;
      const cut=Math.min(1,Math.max(0,(written-at)*240+.5));
      const swept=Math.max(left-erosion,right-(1-erosion),wear-pockets[n]);
      const fill=Math.min(1,Math.max(0,swept*7+.5));
      const rim=4*cut*(1-cut)*(1-fill);
      const dust=4*fill*(1-fill)*cut;
      const fresh=rim+.65*dust;
      mask[i]=original[i]+(218-original[i])*fresh;
      mask[i+1]=original[i+1]+(156-original[i+1])*fresh;
      mask[i+2]=original[i+2]+(98-original[i+2])*fresh;
      mask[i+3]=original[i+3]*cut*(1-fill)*(1-.52*fill);
    }
    last=written;
    lastWear=wear;
    lastLeft=left;
    lastRight=right;
  }
  return {pixels, link, expose, flecks};
}

// Rasterize the remaining inscriptions off the animation thread. The same
// module can still build one synchronously on first paint or in older browsers.
if (typeof document==='undefined' && typeof self!=='undefined') {
  self.onmessage=async ({data:{items,width,height,surface}})=>{
    const font=new FontFace('Camaufalge','url('+new URL('./assets/fonts/Camaufalge.woff2',import.meta.url)+')');
    self.fonts.add(await font.load());
    for (const {entry,index} of items) {
      const tile=makeRelief(entry,width,height,surface);
      self.postMessage({tile,index},[tile.pixels.data.buffer,tile.samples.buffer,tile.release.buffer,tile.clearAt.buffer,tile.pockets.buffer]);
    }
    self.close();
  };
}

export async function createCarving(canvas, entries) {
  await document.fonts.load('64px Camaufalge');
  const ctx=canvas.getContext('2d');
  if (!ctx) throw new Error('Carving requires a canvas');
  const cache=new Map();
  const companyLink=document.getElementById('squoosh');
  const labels=entries.map(entry=>({
    date:entry.querySelector('.date').firstChild.textContent.trim(),
    company:entry.querySelector('.date a')?.textContent,
    role:entry.querySelector('.role').textContent,
    words:entry.querySelector('.words')?.textContent,
    lines:Array.from(entry.querySelector('h1,h2').childNodes)
      .filter(node=>node.nodeType===3).map(node=>node.textContent)
  }));
  let worker;
  function preload(width,height){
    if(!window.Worker || !window.OffscreenCanvas || !FontFace) return;
    try {
      const job=worker=new Worker(import.meta.url,{type:'module'});
      job.onmessage=({data:{index,tile}})=>{
        if(worker===job && !cache.has(index)) cache.set(index,prepare(tile));
      };
      job.onerror=event=>{ event.preventDefault(); job.terminate(); };
      const items=labels.map((entry,index)=>({entry,index})).filter(({index})=>!cache.has(index));
      job.postMessage({items,width,height,surface});
    } catch {
      // Workers may be disabled by the host's content security policy.
    }
  }
  const profiles=await loadProfiles().catch(()=>null);
  const profile=profiles ? new Uint16Array(profiles,3*1024*2,1024) : new Uint16Array(1024);
  let surface, placedLink, lastWear=-1, last=-1, lastAmount=-1, lastWind=-1;
  return {
    resize(w,h,dpr) {
      const width=Math.round(Math.min(1440,Math.max(1030,w*dpr*1.45)));
      const next=projectDune(canvas,profile,w);
      if(width===canvas.width && surface && Math.abs(next.slope-surface.slope)<.001 &&
         Math.abs(next.span-surface.span)<.001 && Math.abs(next.center-surface.center)<.001) return;
      surface=next;
      canvas.width=width;
      canvas.height=Math.round(width/2.06);
      worker?.terminate();
      worker=null;
      cache.clear();
      last=lastAmount=lastWind=-1;
    },
    render(time,progress,x,y,cue) {
      const {width,height}=canvas;
      const {index,written,gust,wear=0,left=0,right=0,direction=-1}=cue ?? {index:Math.round(progress),written:1,gust:0};
      if(last===index && written===lastAmount && gust===lastWind && wear===lastWear) return;
      lastWear=wear;
      last=index;
      lastAmount=written;
      lastWind=gust;
      if(!cache.has(index)) {
        cache.set(index,prepare(makeRelief(labels[index],width,height,surface)));
        if(cache.size===1) preload(width,height);
      }
      const {pixels,link,expose,flecks}=cache.get(index);
      if(link && placedLink!==link) {
        companyLink.style.setProperty('--link-x',link.x/10+'%');
        companyLink.style.setProperty('--link-y',link.y*width/(10*height)+'%');
        companyLink.style.setProperty('--link-width',link.span/10+'%');
        placedLink=link;
      }
      companyLink.classList.toggle('carved',!!link && !gust && written>.046 && wear<.9);
      if(gust===1 || written===0) {
        ctx.clearRect(0,0,width,height);
        return;
      }
      expose(written,left,right,wear);
      ctx.putImageData(pixels,0,0);
      if(written===1 && gust===0 && (wear===0 || wear===1)) return;
      const unit=width/1000;
      for(const [px,py,r,v,t,erase,pocket] of flecks) {
        if(t>written) continue;
        const arrival=direction<0 ? erase : 1-erase;
        if (gust>0 && (direction<0 ? right : left)>1-arrival+.07) continue;
        const weathering=wear>0 && gust===0;
        // Short, low hops follow the same irregular pockets as they fill.
        const age=weathering ? (wear-pocket)*6+.39 : gust>0 ? (gust-arrival)*5+.28 : (written-t)*24;
        if(age<0 || age>1) continue;
        const dx=weathering ? direction*age*(23+59*v) : gust>0 ? direction*age*(85+153*v) : (r-.54)*age*(26+24*v);
        const lift=age*(1-age)*(weathering ? 32 : gust>0 ? 96 : 60)*v;
        const u=px+dx*unit;
        // The canvas already follows the average slope. Add the change
        // of height along the grain's own curved path in that local frame.
        const from=Math.min(64,Math.round(64*px/width));
        const to=Math.max(0,Math.min(64,Math.round(64*u/width)));
        const arc=gust>0 || weathering ? surface.bend[to]-surface.bend[from] : 0;
        const w=py+(arc+age*(r-.6)*21-lift)*unit;
        const fade=Math.min(1,u/(unit*37),(width-u)/(unit*37),w/(unit*25),(height-w)/(unit*25));
        if(fade<=0) continue;
        ctx.globalAlpha=Math.sin(Math.PI*age)*(weathering ? .53 : .82)*fade;
        ctx.fillStyle=r>.38?'#ffe4bc':'#60391d';
        ctx.fillRect(u,w,unit*(1.1+v*2),unit*(1+v));
      }
      ctx.globalAlpha=1;
    }
  };
}
