import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ------------------------------------------------------------------ estado */
const KEY = 'quantumdoor_v2';
const COOLDOWN = 3000;
const MAX_HISTORY = 30;

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && typeof s.open === 'boolean') return s;
  } catch (e) { /* almacenamiento no disponible */ }
  let open = false;
  try { open = localStorage.getItem('puerta_estado') === '1'; } catch (e) { /* versión anterior */ }
  return { open, ts: null, history: [] };
}
function saveState() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* modo privado */ }
}
const state = loadState();

/* ------------------------------------------------------------------ interfaz */
const $ = (id) => document.getElementById(id);
const ui = {
  status: $('status'), since: $('since'), toggle: $('toggle'), label: $('toggleLabel'),
  history: $('history'), list: $('historyList'), hBtn: $('historyBtn'), hClose: $('closeHistory'), intro: $('intro'),
};
const fmtTime = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return 'hace un momento';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 24) return mm ? `hace ${h} h ${mm} min` : `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hace 1 día' : `hace ${d} días`;
}
function when(ts) {
  const d = new Date(ts), today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `hoy, ${fmtTime.format(d)}`;
  if (d.toDateString() === y.toDateString()) return `ayer, ${fmtTime.format(d)}`;
  return `${fmtDay.format(d)}, ${fmtTime.format(d)}`;
}
function renderUI() {
  document.body.classList.toggle('is-open', state.open);
  document.body.classList.toggle('is-closed', !state.open);
  ui.status.textContent = state.open ? 'ABIERTA' : 'CERRADA';
  ui.label.textContent = state.open ? 'Ya la he cerrado' : 'La he dejado abierta';
  ui.since.textContent = state.ts
    ? `${state.open ? 'Abierta' : 'Cerrada'} ${ago(state.ts)} · ${when(state.ts)}`
    : 'Aún no has marcado nada';
  ui.list.innerHTML = state.history.length
    ? state.history.map((h) => `<li class="${h.open ? 'o' : 'c'}"><b>${h.open ? 'ABIERTA' : 'CERRADA'}</b><time>${when(h.ts)}</time></li>`).join('')
    : '<li><span>Sin cambios todavía</span></li>';
}

let cooling = false;
function toggleDoor() {
  if (cooling) return;
  cooling = true;
  state.open = !state.open;
  state.ts = Date.now();
  state.history.unshift({ open: state.open, ts: state.ts });
  state.history.length = Math.min(state.history.length, MAX_HISTORY);
  saveState();
  renderUI();
  burst = 1;
  if (navigator.vibrate) navigator.vibrate(state.open ? [18, 40, 18] : 28);
  ui.toggle.disabled = true;
  ui.toggle.style.setProperty('--cd', `${COOLDOWN}ms`);
  ui.toggle.classList.remove('cooling'); void ui.toggle.offsetWidth; ui.toggle.classList.add('cooling');
  setTimeout(() => { cooling = false; ui.toggle.disabled = false; ui.toggle.classList.remove('cooling'); }, COOLDOWN);
}
ui.toggle.addEventListener('click', toggleDoor);
const setHistory = (show) => { ui.history.hidden = !show; ui.hBtn.setAttribute('aria-expanded', String(show)); };
ui.hBtn.addEventListener('click', () => setHistory(ui.history.hidden));
ui.hClose.addEventListener('click', () => setHistory(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape') setHistory(false); });
setInterval(renderUI, 30000);
addEventListener('storage', (e) => { if (e.key === KEY) { Object.assign(state, loadState()); renderUI(); } });
renderUI();

/* ------------------------------------------------------------------ escena */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#05060f');
scene.fog = new THREE.FogExp2('#05060f', 0.045);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
const target = new THREE.Vector3(0, 0.75, 0);

const COLOR_CLOSED = new THREE.Color('#3aa6ff');
const COLOR_OPEN = new THREE.Color('#2bff9a');
const accent = COLOR_CLOSED.clone();

scene.add(new THREE.AmbientLight('#6b78c9', 0.35));
const key = new THREE.DirectionalLight('#bcd2ff', 1.1); key.position.set(3, 6, 5); scene.add(key);
const glow = new THREE.PointLight('#3aa6ff', 18, 9, 1.6); glow.position.set(0, 1.6, 1.2); scene.add(glow);

// estrellas
{
  const n = 2600, pos = new Float32Array(n * 3), sz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = 35 + Math.random() * 45, t = Math.random() * Math.PI * 2, p = Math.acos(2 * Math.random() - 1);
    pos.set([r * Math.sin(p) * Math.cos(t), Math.abs(r * Math.cos(p)) * 0.8 - 4, r * Math.sin(p) * Math.sin(t)], i * 3);
    sz[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(sz, 1));
  var stars = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute float seed; uniform float uTime; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv;
      gl_PointSize = (1.2 + seed * 2.2) * (60. / -mv.z); vA = .45 + .55 * sin(uTime * (0.6 + seed * 2.) + seed * 40.); }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - .5); if(d > .5) discard;
      gl_FragColor = vec4(vec3(.82,.88,1.), vA * smoothstep(.5,.0,d)); }`,
  }));
  scene.add(stars);
}

// suelo: rejilla que se difumina
const floorMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uColor: { value: accent }, uTime: { value: 0 }, uOpen: { value: 0 } },
  vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform vec3 uColor; uniform float uTime, uOpen; varying vec2 vP;
    void main(){ vec2 g = abs(fract(vP * .9) - .5) / fwidth(vP * .9); float line = 1. - min(min(g.x, g.y), 1.);
      float r = length(vP); float fade = smoothstep(11., 1.5, r);
      float ring = smoothstep(.06, 0., abs(r - mod(uTime * .9, 9.))) * (.35 + uOpen * .65);
      float pool = smoothstep(2.4, 0., length(vP - vec2(0., .6))) * (.3 + uOpen * .35);
      gl_FragColor = vec4(uColor, (line * .22 + ring * .5) * fade + pool * .35); }`,
});
const floor = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), floorMat);
floor.rotation.x = -Math.PI / 2; scene.add(floor);

// marco de la puerta
const W = 1.9, H = 3.1, T = 0.18;
const frame = new THREE.Group(); scene.add(frame);
const metal = new THREE.MeshStandardMaterial({ color: '#141a2e', metalness: 0.85, roughness: 0.32 });
const neon = new THREE.MeshBasicMaterial({ color: accent, toneMapped: false });
const addBox = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); frame.add(b); return b; };
addBox(T, H + T, 0.5, -W / 2 - T / 2, H / 2, 0, metal);
addBox(T, H + T, 0.5, W / 2 + T / 2, H / 2, 0, metal);
addBox(W + T * 2, T, 0.5, 0, H + T / 2, 0, metal);
addBox(W + T * 2 + 0.3, 0.08, 0.9, 0, 0.04, 0.1, metal);
for (const x of [-W / 2 - 0.005, W / 2 + 0.005]) addBox(0.025, H, 0.04, x, H / 2, 0.26, neon);
addBox(W + 0.02, 0.025, 0.04, 0, H + 0.005, 0.26, neon);
const keystone = addBox(0.5, 0.06, 0.06, 0, H + T + 0.12, 0.2, neon);

// portal detrás de la puerta
const portalMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uColor: { value: accent } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform float uTime, uOpen; uniform vec3 uColor; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
      return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
    void main(){ vec2 p = (vUv - .5) * vec2(1., 1.63); float r = length(p), a = atan(p.y, p.x);
      float sw = a + 3.2 / (r + .25) - uTime * .9;
      float v = n(vec2(cos(sw), sin(sw)) * 2.5 + r * 6. - uTime * .4) * .6 + n(p * 7. + uTime * .3) * .4;
      float core = smoothstep(.55, 0., r); float edge = smoothstep(.5, .46, max(abs(p.x) * 1.0, abs(p.y) * .62));
      vec3 c = mix(uColor * .22, mix(uColor, vec3(1.), .35), pow(v, 2.2) * core);
      gl_FragColor = vec4(c * (.25 + uOpen * .55), edge * (.35 + uOpen * .55)); }`,
});
const portal = new THREE.Mesh(new THREE.PlaneGeometry(W, H), portalMat);
portal.position.set(0, H / 2, -0.02); frame.add(portal);

// hoja de la puerta, con bisagra a la izquierda
const hinge = new THREE.Group(); hinge.position.set(-W / 2, 0, 0.14); frame.add(hinge);
const panelTex = (() => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 416;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 416);
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.lineCap = 'round';
  g.strokeRect(18, 18, 220, 380);
  const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(7);
  for (let i = 0; i < 26; i++) {
    let x = 30 + rnd() * 196, y = 30 + rnd() * 356; g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 3; k++) { if (rnd() > .5) x += (rnd() - .5) * 120; else y += (rnd() - .5) * 120;
      x = Math.min(226, Math.max(30, x)); y = Math.min(386, Math.max(30, y)); g.lineTo(x, y); }
    g.globalAlpha = .55; g.stroke(); g.globalAlpha = 1; g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill();
  }
  g.lineWidth = 5; g.beginPath(); g.arc(128, 208, 38, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(128, 186); g.lineTo(128, 230); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const panelMat = new THREE.MeshStandardMaterial({
  color: '#0e1426', metalness: 0.75, roughness: 0.38, emissive: accent, emissiveMap: panelTex, emissiveIntensity: 0.9,
});
const panel = new THREE.Mesh(new THREE.BoxGeometry(W - 0.03, H - 0.03, 0.09), panelMat);
panel.position.set(W / 2, H / 2, 0); hinge.add(panel);
const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 16), neon);
handle.position.set(W - 0.22, H / 2, 0.08); hinge.add(handle);

// partículas que salen del portal al abrir
const PN = 700;
const partGeo = new THREE.BufferGeometry();
{
  const seed = new Float32Array(PN * 3);
  for (let i = 0; i < PN; i++) seed.set([Math.random(), Math.random(), Math.random()], i * 3);
  partGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PN * 3), 3));
  partGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
}
const partMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uColor: { value: accent }, uBurst: { value: 0 } },
  vertexShader: `attribute vec3 seed; uniform float uTime, uOpen, uBurst; varying float vA;
    void main(){ float life = fract(seed.z + uTime * (.12 + seed.y * .15));
      float ang = seed.x * 6.2832 + life * 3.;
      vec3 p = vec3(cos(ang) * (.15 + life * 1.1) * .8, 1.55 + sin(ang) * (.2 + life * 1.3), -.05 + life * (2.6 + uBurst * 2.));
      vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
      gl_PointSize = (2. + seed.y * 4.) * (8. / -mv.z) * (1. + uBurst);
      vA = sin(life * 3.1416) * (uOpen * .45 + uBurst * .4); }`,
  fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - .5); if(d > .5) discard;
    gl_FragColor = vec4(mix(uColor, vec3(1.), .35), vA * smoothstep(.5, 0., d)); }`,
});
const particles = new THREE.Points(partGeo, partMat); particles.frustumCulled = false; frame.add(particles);

// anillos holográficos flotantes
const rings = [];
for (let i = 0; i < 3; i++) {
  const r = new THREE.Mesh(new THREE.TorusGeometry(2.25 + i * 0.32, 0.006, 8, 160),
    new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.35 - i * 0.08, toneMapped: false }));
  r.position.set(0, 1.55, -0.3 - i * 0.2); r.scale.y = 1.25; rings.push(r); scene.add(r);
}

/* ------------------------------------------------------------------ posproceso */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.75, 0.5, 0.2);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
  camera.aspect = w / h;
  const portrait = w / h < 0.8;
  camera.fov = portrait ? 58 : 42;
  camera.updateProjectionMatrix();
  base.set(0, portrait ? 1.6 : 1.45, portrait ? 9.6 : 9.0);
}
const base = new THREE.Vector3();
addEventListener('resize', resize); resize();

/* ------------------------------------------------------------------ interacción */
const pointer = new THREE.Vector2(), look = new THREE.Vector2();
addEventListener('pointermove', (e) => { look.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5); });
const ray = new THREE.Raycaster();
canvas.addEventListener('click', (e) => {
  pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(pointer, camera);
  if (ray.intersectObjects([panel, portal, ...frame.children], false).length) toggleDoor();
});

/* ------------------------------------------------------------------ bucle */
let openness = state.open ? 1 : 0, burst = 0, last = performance.now();
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function frameLoop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  openness += ((state.open ? 1 : 0) - openness) * Math.min(1, dt * 2.6);
  burst = Math.max(0, burst - dt * 1.4);
  const e = ease(Math.min(1, Math.max(0, openness)));

  accent.copy(COLOR_CLOSED).lerp(COLOR_OPEN, e);
  neon.color.copy(accent); glow.color.copy(accent); glow.intensity = 12 + e * 6 + burst * 14;
  panelMat.emissive.copy(accent); panelMat.emissiveIntensity = 0.75 + Math.sin(t * 2) * 0.12 + burst;
  rings.forEach((r, i) => { r.material.color.copy(accent); r.rotation.z = t * (0.08 + i * 0.05) * (i % 2 ? -1 : 1); });
  keystone.scale.x = 1 + Math.sin(t * 3) * 0.08;

  hinge.rotation.y = -1.92 * e;
  portalMat.uniforms.uOpen.value = e; portalMat.uniforms.uTime.value = t;
  partMat.uniforms.uOpen.value = e; partMat.uniforms.uTime.value = t; partMat.uniforms.uBurst.value = burst;
  floorMat.uniforms.uOpen.value = e; floorMat.uniforms.uTime.value = t;
  stars.material.uniforms.uTime.value = t; stars.rotation.y = t * 0.004;
  bloom.strength = 0.75 + burst * 0.35;

  const k = reduce ? 0 : 1;
  camera.position.set(base.x + look.x * 1.1 * k + Math.sin(t * 0.25) * 0.15 * k, base.y - look.y * 0.5 * k, base.z);
  camera.lookAt(target);
  composer.render();
  requestAnimationFrame(frameLoop);
}
requestAnimationFrame((n) => { last = n; frameLoop(n); setTimeout(() => ui.intro.classList.add('done'), 700); });

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
window.__qd = { toggleDoor, state };
