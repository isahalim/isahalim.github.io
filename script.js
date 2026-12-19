const $ = selector => document.querySelector(selector);
const entries = [...document.querySelectorAll('.story article')];
const stops = [...document.querySelectorAll('.stops div')];
const last = entries.length - 1;
const loopEnd = entries.length;
const cycle = index => index % loopEnd;
const unit = n => Math.min(1,Math.max(0,n));
const dwell = 10;
let paused = false;
const gallery = $('#projects');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const useNavigator = document.documentElement.dataset.navigator === '1';
const clamp = value => Math.max(0, Math.min(last, value));

let active = 0;
let target = 0;
let progress = 0;
let speed = 0;
let windDirection = -1, breeze = -1, drift = 0;

function showStill(index) {
  const still = $('#still');
  still.classList.toggle('carried', index === 0);
  const opening = useNavigator ? 'navigator.webp?v=1' : '0.webp?v=41';
  still.src = 'assets/stills/' + (index === 0 ? opening : index + '.webp?v=25');
  still.hidden = false;
}

function select(index) {
  if (index === active) return;
  entries[active].hidden = true;
  active = index;
  const entry = entries[index];
  entry.hidden = false;
  $('#object-link').href = entry.dataset.url;
  $('#object-link').ariaLabel = entry.dataset.linkLabel;
  if (!$('#still').hidden) showStill(index);
}

// Commit one stop per gesture, and animate only the scene. Native smooth
// scrolling and CSS snapping otherwise compete with the morph mid-turn.
function moveTo(index, instant = false, wrap = false) {
  // Only autoplay uses a virtual stop past the tesseract. It has the
  // opening geometry and scroll offset, and allows one continuous turn.
  const next = wrap ? loopEnd : clamp(index);
  if (next !== target && !instant) {
    windDirection = Math.sign(target-next);
    if ((next-progress)*(target-progress) < 0) speed = 0;
  }
  target = next;
  if (instant || reduced.matches) {
    speed = 0;
    progress = target;
  }
  window.scrollTo({ top: stops[cycle(target)].offsetTop, behavior: 'instant' });
  requestFrame();
}
function step(delta) {
  // A reversal cancels any queued stops beyond the visible sculpture.
  if (target===loopEnd && delta>0) return;
  if ((target-progress)*delta < 0) {
    moveTo(delta > 0 ? Math.ceil(progress) : Math.floor(progress));
  } else moveTo(target + delta);
}

window.addEventListener('keydown', event => {
  if (gallery.open || event.altKey || event.ctrlKey || event.metaKey) return;
  switch(event.key) {
    case 'p': case 'P': paused=!paused; break;
    case ' ': if(event.target.closest('button')) return;
      step(event.shiftKey ? -1 : 1); break;
    case 'ArrowRight': case 'ArrowDown': case 'PageDown': step(1); break;
    case 'ArrowLeft': case 'ArrowUp': case 'PageUp': step(-1); break;
    case 'Home': moveTo(0); break;
    case 'End': moveTo(last); break;
    default: return;
  }
  event.preventDefault();
});

// Filter momentum in the committed direction only. A new gesture can
// interrupt the current one even if the trackpad never goes silent.
let wheelDistance = 0, lastWheel = -Infinity, lastStep = -Infinity;
let committed = 0, weakest = 0;
window.addEventListener('wheel', event => {
  if (gallery.open || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  event.preventDefault();
  const now = performance.now();
  const dy = event.deltaY * [1, 20, innerHeight][event.deltaMode];
  const direction = Math.sign(dy), magnitude = Math.abs(dy);
  const idle = now - lastWheel;
  lastWheel = now;
  if (idle > 140 || dy*wheelDistance < 0) wheelDistance = 0;
  if (idle > 140) committed = 0;
  if (committed === direction) {
    // A second push can accelerate gradually out of the momentum tail.
    // A held wheel also repeats without needing a break between events.
    const elapsed = now-lastStep;
    const renewed = elapsed > 180 && (idle > 80 || magnitude >= Math.max(6,weakest*1.8));
    const held = elapsed > 460 && magnitude >= Math.max(3,weakest);
    weakest = Math.min(weakest,magnitude);
    if (!renewed && !held) return;
    committed = 0;
  }
  wheelDistance += dy;
  if (Math.abs(wheelDistance) >= 32) {
    step(direction);
    committed = direction;
    weakest = magnitude;
    wheelDistance = 0;
    lastStep = now;
  }
}, {passive: false});

let swipe = null;
window.addEventListener('touchstart', e => {
  const finger = e.touches[0];
  swipe = !gallery.open && !trunk.contains(e.target) && e.touches.length === 1 && (window.visualViewport?.scale ?? 1) === 1
    ? {x:finger.clientX, y:finger.clientY, direction:0} : null;
}, {passive:true});
window.addEventListener('touchmove', e => {
  if (!swipe || e.touches.length !== 1 || gallery.open) return;
  const dx = swipe.x-e.touches[0].clientX, dy = swipe.y-e.touches[0].clientY;
  if (Math.abs(dx) > Math.abs(dy) && !swipe.direction) return;
  if (e.cancelable) e.preventDefault();
  // Measure a return swipe from its turning point, even before finger-up.
  if (swipe.direction*dy <= 0) {
    if (Math.abs(dy) < 32) return;
    swipe.direction = Math.sign(dy);
    step(swipe.direction);
  }
  swipe.y = e.touches[0].clientY;
}, {passive:false});
function endSwipe() { swipe = null }
window.addEventListener('touchend', endSwipe);
window.addEventListener('touchcancel', endSwipe);

// Browser history, assistive technology and direct scrollTo calls can
// move the document independently of the gesture handlers.
function readScroll() {
  if (gallery.open) return;
  const offset = scrollY - stops[cycle(target)].offsetTop;
  if (Math.abs(offset) < 2) return;
  const stride = stops[1].offsetTop;
  const index = Math.abs(offset) >= stride ? Math.round(scrollY/stride)
    : target + (Math.abs(offset) > Math.min(48,stride*.18) ? Math.sign(offset) : 0);
  moveTo(index);
}
window.addEventListener('scroll', readScroll);

// One clock keeps the selected light, material and captions together. Unavailable
// GPU contexts fall back independently to stills rendered with the same shaders.
const layers = new Map();
const carving = $('#carving');
carving.classList.add('loading');
let pending = false, previous = 0, time = 0;
let pointerX = 0, pointerY = 0, x = 0, y = 0;
let tracking = false;
function requestFrame() {
  if (!pending && !document.hidden && !gallery.open) {
    pending = true;
    requestAnimationFrame(draw);
  }
}
// The old relief freezes at its current stroke when a gust starts. Keep
// clearing it across reversals and skipped stages, then write where we land.
let inscription = null;
function inscriptionFrame(t, p, instant) {
  const index = cycle(Math.round(p));
  if (instant || !inscription) {
    inscription = { index, start: t, written: instant ? 1 : 0, wear:0, clearing: null,
      direction:windDirection, left:0, right:0, trail:0 };
  }
  const state = inscription;
  // The incoming text may begin while the sculpture is still settling.
  // Only start another gust when we actually leave that destination.
  if (state.clearing === null && cycle(target) !== state.index && Math.abs(p-state.index) > .055) {
    state.clearing = t;
    state.direction = windDirection;
  }
  if (state.clearing !== null) {
    // Retain the filled-in portion of the carving while the old plume
    // dissipates and a fresh one rolls in from the opposite edge.
    if (state.direction !== windDirection) {
      state.trail = Math.min(1,(t-state.clearing)/.86);
      state.direction = windDirection;
      state.clearing = t;
    }
    const gust = Math.min(1,(t-state.clearing)/.86);
    if (state.direction < 0) state.left = Math.max(state.left,gust);
    else state.right = Math.max(state.right,gust);
    if (gust < 1 || Math.abs(Math.round(p)-p) > .13 || index !== cycle(target)) return { ...state, gust };
    state.start = t;
    state.index = index;
    state.clearing = null;
    state.left = state.right = state.trail = 0;
    state.written = state.wear = 0;
  }
  state.wear = instant || paused ? 0 : unit((t-state.start-6.7)/(dwell-6.7));
  state.written = Math.max(state.written, Math.min(1,(t-state.start)/4.1));
  return { ...state, gust: 0 };
}

function draw(now) {
  pending = false;
  if (gallery.open || document.hidden) return;
  // Cap idle rendering on high refresh displays.
  if (!reduced.matches && layers.size && now - previous < 15 && progress === target) {
    requestFrame();
    return;
  }
  const dt = Math.min(.08, (now - previous) / 1000);
  previous = now;
  if (!reduced.matches) time += dt;
  const blend = 1 - Math.exp(-dt * 12);
  x += (pointerX - x) * blend;
  y += (pointerY - y) * blend;
  // Ease into the turn, cruise, then brake over the final fraction.
  // Carry speed through queued stops without overshooting a destination.
  const distance = target-progress;
  const remaining = Math.abs(distance);
  const acceleration = 6.8;
  // Leave time for the silhouette to turn and fold into the globe.
  const opening = useNavigator ? unit((.73-Math.min(progress,loopEnd-progress))/.24) : 0;
  const cruise = 1.14 - .46*opening + 1.32*Math.max(0, remaining-1);
  speed = Math.min(speed+acceleration*dt, cruise, Math.sqrt(2*acceleration*remaining));
  if (reduced.matches || remaining <= Math.max(.0005,speed*dt)) {
    progress = target;
    speed = 0;
  } else {
    progress += Math.sign(distance)*speed*dt;
  }
  if (progress===loopEnd) progress=target=0;
  const index = cycle(Math.round(progress));
  select(index);
  if (!paused && !reduced.matches && !showingDegree && progress===target && inscription &&
      inscription.clearing===null && time-inscription.start>=dwell) {
    moveTo(target+1,false,target===last);
  }
  const cue = inscriptionFrame(time, progress, reduced.matches);
  breeze += (windDirection-breeze)*blend;
  if (!reduced.matches) drift += dt*breeze;
  cue.breeze = breeze;
  cue.drift = drift;
  if (useNavigator) cue.tracking = tracking && !reduced.matches;
  const hovering=Number(overTrunk || focusTrunk);
  const follow=reduced.matches || !inflation ? 1 : 1-Math.exp(-dt*23);
  trunkPoint.x+=(trunkTarget.x-trunkPoint.x)*follow;
  trunkPoint.y+=(trunkTarget.y-trunkPoint.y)*follow;
  inflation=reduced.matches ? hovering : unit(inflation+dt*(hovering ? 4.4 : -1.75));
  cue.inflation=inflation*inflation*(3-2*inflation);
  cue.trunkPoint=trunkPoint;
  const direction = showingDegree ? 1 : -1;
  formation = reduced.matches ? Number(showingDegree) :
    unit(formation + direction*dt/(showingDegree ? 1.12 : 3.25));
  cue.formation = formation;
  cue.spring = reduced.matches ? 0 : trunkSpring(time-springStart);
  for (const [canvas, layer] of layers) {
    if (reduced.matches) layer.render(0, index, 0, 0, cue);
    else layer.render(time, progress, x, y, cue);
    if (!canvas.classList.contains('live')) {
      canvas.classList.remove('loading');
      canvas.classList.add('live');
      if (canvas.id === 'object') $('#still').hidden = true;
    }
  }
  if (!reduced.matches && (layers.size || progress !== target)) requestFrame();
}
function resize() {
  for (const [canvas, layer] of layers) {
    layer.resize(canvas.clientWidth, canvas.clientHeight, Math.min(devicePixelRatio, 2));
  }
  moveTo(target,false,target===loopEnd);
}
async function mount(canvas, factory) {
  try {
    const layer = await factory(canvas);
    layers.set(canvas, layer);
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      canvas.classList.remove('live');
      layers.delete(canvas);
      if (canvas.id === 'object') {
        canvas.parentElement.style.removeProperty(useNavigator ? '--grounded' : '--carrying');
        showStill(active);
      }
    }, { once: true });
    canvas.addEventListener('webglcontextrestored', () => mount(canvas, factory), { once: true });
    layer.resize(canvas.clientWidth, canvas.clientHeight, Math.min(devicePixelRatio, 2));
    requestFrame();
  } catch (error) {
    canvas.classList.remove('loading');
    console.warn('Using static ' + canvas.id, error);
  }
}
window.addEventListener('resize', resize);
window.addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse') return;
  tracking = true;
  pointerX = 2 * event.clientX / innerWidth - 1;
  pointerY = 2 * event.clientY / innerHeight - 1;
});
function releasePointer() {
  tracking = false;
  pointerX = pointerY = 0;
}
if (useNavigator) {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = 'navigator.css?v=1';
  style.onload = resize;
  document.head.append(style);
  document.addEventListener('pointerleave', releasePointer);
  window.addEventListener('blur', releasePointer);
}
document.addEventListener('visibilitychange', requestFrame);
reduced.addEventListener('change', requestFrame);

gallery.addEventListener('close', () => {
  if (location.hash === '#projects') history.replaceState(null, '', location.pathname + location.search);
  requestFrame();
});
gallery.onclick = event => { if (event.target === gallery) gallery.close() };
gallery.querySelectorAll('details').forEach(detail => {
  detail.ontoggle = () => {
    if (gallery.open && detail.open) detail.scrollIntoView({block: 'nearest'});
  };
});
$('.comparison input').oninput = event => {
  $('.comparison').style.setProperty('--split', event.target.value + '%');
};
$('#prompt').onclick = event => {
  const button = event.currentTarget;
  const prompt = button.textContent === 'friendly' ? 'hostile' : 'friendly';
  button.textContent = prompt;
  $('.comparison img').src = prompt + '_combo_saliency.gif';
  $('.comparison img + img').src = prompt + '_combo_plain.gif';
};

// Keep native link activation for mouse, keyboard and short taps.
const trunk=$('#scholar'), degree=$('#uw');
let overTrunk=false, focusTrunk=false, inflation=0;
const trunkPoint={x:0,y:0};
const trunkTarget={x:0,y:0};
function trackTrunk(e) {
  trunkTarget.x=e.clientX/innerWidth;
  trunkTarget.y=1-e.clientY/innerHeight;
  requestFrame();
}
let showingDegree=false, formation=0, fadeTimer, springStart=-Infinity;
function showEducation(held=false) {
  clearTimeout(fadeTimer);
  showingDegree=true;
  degree.classList.add('revealed');
  if(!held) fadeTimer=setTimeout(hideEducation,6500);
  requestFrame();
}
function hideEducation() {
  clearTimeout(fadeTimer);
  showingDegree=false;
  degree.classList.remove('revealed');
  requestFrame();
}
function trunkSpring(age) {
  return age<.47 ? Math.sin(age*34)*Math.exp(-age*8.6) : 0;
}
function pressTrunk() {
  springStart=time;
  requestFrame();
}
trunk.addEventListener('pointerenter',e=>{
  if(e.pointerType==='touch') return;
  overTrunk=true;
  trackTrunk(e);
  showEducation();
});
trunk.addEventListener('pointerleave',e=>{
  if(e.pointerType==='touch') return;
  overTrunk=false;
  hideEducation();
});
trunk.addEventListener('focus',()=>{
  focusTrunk=trunk.matches(':focus-visible');
  if(focusTrunk) {
    const box=trunk.getBoundingClientRect();
    trackTrunk({clientX:box.x+box.width/2,clientY:box.y+box.height/2});
    showEducation();
  }
});
trunk.addEventListener('blur',()=>{
  focusTrunk=false;
  if(!overTrunk) hideEducation();
});
const tapLimit=350;
let touch=null, suppressClick=false;
trunk.addEventListener('pointerdown',e=>{
  if(!e.isPrimary || e.button!==0) return;
  suppressClick=false;
  if(e.pointerType!=='touch') return pressTrunk();
  touch={id:e.pointerId,start:e.timeStamp,x:e.clientX,y:e.clientY};
  trunk.setPointerCapture(e.pointerId);
  overTrunk=true;
  trackTrunk(e);
  showEducation(true);
});
trunk.addEventListener('pointermove',e=>{
  if(e.pointerType==='touch') {
    if(e.pointerId!==touch?.id) return;
    if(Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>12) suppressClick=true;
  }
  if(overTrunk) trackTrunk(e);
});
function endTrunkTouch(e) {
  if(e.pointerId!==touch?.id) return;
  suppressClick ||= e.type!=='pointerup' || e.timeStamp-touch.start>=tapLimit ||
    Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>12;
  touch=null;
  overTrunk=false;
  hideEducation();
  if(!suppressClick) pressTrunk();
}
trunk.addEventListener('pointerup',endTrunkTouch);
trunk.addEventListener('pointercancel',endTrunkTouch);
trunk.addEventListener('lostpointercapture',endTrunkTouch);
trunk.addEventListener('contextmenu',e=>{
  if(touch || e.pointerType==='touch') e.preventDefault();
});
trunk.addEventListener('click',e=>{
  if(suppressClick && (e.detail>0 || e.pointerType==='touch')) e.preventDefault();
  else if(e.detail===0) pressTrunk();
});

function followHash() {
  if (location.hash === '#projects') gallery.showModal();
  if (location.hash === '#uw') showEducation();
  const initial = entries.findIndex(entry => '#' + entry.id === location.hash);
  if (initial >= 0) moveTo(initial, true);
}
window.addEventListener('hashchange', followHash);
followHash();
readScroll();
progress = target;
if (progress === 0) showStill(0);
select(Math.round(progress));
mount($('#landscape'), async canvas => (await import('./landscape.js?v=25')).createLandscape(canvas));
mount($('#tree'), async canvas => (await import('./tree.js?v=39')).createTree(canvas, degree));
mount($('#carving'), async canvas => (await import('./carving.js?v=43')).createCarving(canvas, entries));
mount($('#object'), async canvas => (await import('./sculptures.js?v=45')).createSculpture(canvas));
