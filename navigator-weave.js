import * as THREE from './vendor/three.module.js';

// Linear coverage masks. Keep the thread colour and depth in the sand shader
// so the same pattern catches the light differently on each fold.
function tile(span, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillRect(0,0,512,512);
  ctx.scale(512/span,512/span);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff';
  draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function cape(ctx) {
  // One repeat moves up four pitches. The narrowing on the steep side
  // keeps a sliver of unworked cloth between adjacent strands.
  const flute = new Path2D(`
    M0 -3 C57 -3 106 108 157 108 C231 108 226 -163 320 -163
    V-157 C231 -157 236 114 157 114 C102 114 55 3 0 3 Z`);
  ctx.fillStyle = '#fff';
  for (let y=-120; y<=480; y+=40) {
    ctx.save();
    ctx.translate(0,y);
    ctx.fill(flute);
    ctx.restore();
  }
  // A continuous knot connects the hollow eye and the swept, solid fin.
  const cord = new Path2D(`
    M122 14 C182 4 150 71 222 92 L197 112
    C253 159 125 138 153 200 Q171 218 215 242
    L156 305 122 334
    M-60 166 C43 108 -76 83 30 78
    M19 116 C101 160 16 284 102 260
    C148 245 158 267 184 272 L220 239
    C143 158 227 187 260 166
    M102 260 C71 314 37 302 10 348
    M10 28 Q39 11 122 14 M94 202 Q66 174 125 113 T197 112`);
  const fin = new Path2D(`M-10 82 C-3 70 62 82 104 24
      C75 83 9 71 56 146 C43 131 -20 131 -10 82Z`);
  const eye = new Path2D(`M46 242 C87 208 86 181 128 181
    C175 181 170 257 115 246 Q71 237 46 242Z
    M95 220 C91 187 152 182 151 217 C150 244 98 247 95 220Z`);
  ctx.lineWidth = 4;
  for (const x of [0,320]) for (const y of [-320,0]) {
    ctx.save();
    ctx.translate(x,y);
    ctx.stroke(cord);
    ctx.fill(fin);
    ctx.fill(eye,'evenodd');
    ctx.restore();
  }
}

function stole(ctx) {
  ctx.translate(150,150);
  function circle(x,y,r,width,clear=false) {
    ctx.beginPath();
    ctx.arc(x,y,r,0,Math.PI*2);
    if (clear) ctx.fill();
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function line(d,width=3.8) {
    ctx.lineWidth = width;
    ctx.stroke(new Path2D(d));
  }
  // Half-rosettes above and below the roundel meet across the tile seam.
  for (const side of [-1,1]) {
    ctx.save();
    ctx.scale(side,1);
    ctx.beginPath();
    ctx.rect(0,-150,150,300);
    ctx.clip();
    for (const end of [-150,150]) {
      ctx.save();
      ctx.translate(68,end);
      for (let i=0; i<15; i++) {
        ctx.rotate(Math.PI/15);
        line('M48 0H157 M-48 0H-157',4);
      }
      for (const r of [65,55,45]) circle(0,0,r,3.5,true);
      line('M0 -45 Q18 -16 39 22 Q0 30 -39 22 Q-18 -16 0 -45Z',3);
      ctx.restore();
    }
    ctx.restore();
  }
  circle(0,0,137,4,true);
  circle(0,0,111,4);
  circle(0,52,40,4);
  circle(0,52,34,3);
  line('M0 18 Q6 36 17 40 Q32 58 29 69 Q10 69 0 77 Q-9 71 -29 69 Q-27 53 -16 41 Q-9 34 0 18Z',3);
  circle(0,-82,17,4.5);
  for (const side of [-1,1]) {
    ctx.save();
    ctx.scale(side,1);
    // Five parallel ribs sweep from each fork around the central seal.
    for (let i=0; i<5; i++) {
      const x=23+5*i, y=9-10*i;
      const tip=32+13*i, bottom=97-6*i-1.1*i*i;
      line(`M${x} ${y} Q${66+12*i} ${35-6*i} ${tip} ${bottom} l8 -4`);
    }
    line('M4 -65 V8 H16 L52 -56 M19 -41 Q28 -21 10 -7 Q17 -22 19 -41Z');
    line('M25 -108 C23 -75 42 -55 23 -38 M110 -6 C60 -11 86 -36 55 -46');
    circle(58,-65,17,3.8,true);
    circle(58,-65,10,3.5);
    circle(85,-31,12,3.5,true);
    circle(85,-31,6,3);
    line('M32 -106 Q32 -88 42 -72 M75 -65 Q73 -52 98 -48');
    line('M145 -150V150',3.5);
    ctx.restore();
  }
}

export function createWeave() {
  return { cape:tile(320,cape), stole:tile(300,stole) };
}
