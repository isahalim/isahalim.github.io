// The pen and the soles disturb the same sand. Coordinates increase
// right and down, with light arriving from the tree above the dune.
export function sandGrain(random) {
  const noise=Float32Array.from({length:65536},()=>random()-.5);
  const sample=(x,y)=>noise[(x&255)+((y&255)<<8)];
  return function grit(x,y) {
    const a=Math.floor(x),b=Math.floor(y);
    const u=x-a,v=y-b;
    return (1-v)*((1-u)*sample(a,b)+u*sample(a+1,b))+
           v*((1-u)*sample(a,b+1)+u*sample(a+1,b+1));
  };
}

export function sandHeight(edge,pressure,chip,clod,individual,packed,downhill,small) {
  const depth=Math.min(10,Math.max(0,edge+.75))*pressure;
  const bank=Math.max(0,1-Math.abs(edge+2.6)/(7.4+3.6*packed));
  const loose=bank*bank*(1.85+3.25*clod+2.5*chip+1.66*individual);
  const spill=Math.max(0,1-Math.abs(edge+7)/20);
  const gravel=spill*Math.max(0,chip+.69*clod+individual*.69+.34*downhill-.28)*4.35;
  const crumbs=individual>.412 && clod>.06 && edge<-6 ? spill*1.9 : 0;
  return (loose*pressure+gravel+crumbs)*(small ? .44 : .92)-depth*(1.06+.19*clod)+.24*individual;
}

export function sandLighting(width,scale) {
  const step=Math.max(1,Math.round(scale*1.15));
  const rays=[1.5,3,5,8,12,17].map(r=>[Math.round(.85*r*scale)-width*Math.round(.53*r*scale),r]);
  return function shade(mask,field,i,edge,grain,slope,bankY,small,opacity=1) {
    const z=field[i];
    // Trace up the light vector toward the tree. Expelled grains shade the
    // sand behind them, including outside the actual silhouette of a stroke.
    let horizon=0;
    for(const [offset,r] of rays) horizon=Math.max(horizon,(field[i+offset]-z)/r);
    const tx=(field[i+step]-field[i-step])*scale/(2*step);
    const ty=(field[i+step*width]-field[i-step*width])*scale/(2*step);
    // Perturb the local dune normal by the bevel gradient. Subtract the
    // uncut surface response so highlights blend into the ground.
    const base=(.66-.85*slope+.53*bankY)/Math.hypot(1,slope,bankY);
    const diffuse=(.66-.85*(tx+slope)+.53*(ty+bankY))/Math.hypot(1,tx+slope,ty+bankY);
    const sun=Math.max(0,Math.min(1,(.96-horizon)*2.25));
    const shelter=Math.max(0,Math.min(1,-z*.16));
    const thickness=Math.max(0,Math.min(1,(edge+25)/19));
    const occlusion=Math.min(1,Math.max(0,edge+.7))*(.68+.48*shelter);
    const light=(Math.max(0,diffuse)*sun-base)*.86-.21*shelter+.13*grain
      -occlusion*(small ? .285 : .088);
    const highlight=light>0;
    mask[4*i]=highlight?255:42;
    mask[4*i+1]=highlight?230:23;
    mask[4*i+2]=highlight?179:14;
    mask[4*i+3]=Math.abs(light)*(highlight?390:289)*thickness*opacity;
  };
}
