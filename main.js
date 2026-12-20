import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ================================================================ estado */
const KEY = 'quantumdoor_v3';
const COOLDOWN = 3000;

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem('quantumdoor_v2'));
    if (s && typeof s.open === 'boolean') return { total: s.history?.length || 0, ...s };
  } catch (e) { /* sin almacenamiento */ }
  let open = false;
  try { open = localStorage.getItem('puerta_estado') === '1'; } catch (e) { /* versión antigua */ }
  return { open, ts: null, history: [], total: 0 };
}
const state = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* modo privado */ } };

/* ================================================================ interfaz */
const $ = (id) => document.getElementById(id);
const el = {
  status: $('status'), since: $('since'), act: $('toggle'), label: $('toggleLabel'), count: $('count'),
  log: $('history'), list: $('historyList'), open: $('historyBtn'), close: $('closeHistory'), veil: $('veil'),
};
const hm = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });
const dm = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'ahora mismo';
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return r ? `hace ${h} h ${r} min` : `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hace un día' : `hace ${d} días`;
}
function when(ts) {
  const d = new Date(ts), now = new Date(), y = new Date(); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return `hoy, ${hm.format(d)}`;
  if (d.toDateString() === y.toDateString()) return `ayer, ${hm.format(d)}`;
  return `${dm.format(d)}, ${hm.format(d)}`;
}
function render() {
  document.body.classList.toggle('open', state.open);
  document.body.classList.toggle('closed', !state.open);
  el.status.firstChild.nodeValue = state.open ? 'Abierta' : 'Cerrada';
  el.label.textContent = state.open ? 'Ya la he cerrado' : 'Marcar como abierta';
  el.since.textContent = state.ts ? `${ago(state.ts)} — ${when(state.ts)}` : 'Aún sin registrar';
  el.count.textContent = String(state.total).padStart(3, '0');
  el.list.innerHTML = state.history.length
    ? state.history.map((h) => `<li class="${h.open ? 'o' : 'c'}"><b>${h.open ? 'Abierta' : 'Cerrada'}</b><time>${when(h.ts)}</time></li>`).join('')
    : '<li><span></span><span>Sin registros</span></li>';
}

let cooling = false;
function toggle() {
  if (cooling) return;
  cooling = true;
  state.open = !state.open;
  state.ts = Date.now();
  state.total += 1;
  state.history.unshift({ open: state.open, ts: state.ts });
  state.history.length = Math.min(state.history.length, 30);
  save(); render();
  kick = 1;
  if (navigator.vibrate) navigator.vibrate(state.open ? 12 : [10, 60, 22]);
  el.act.style.setProperty('--cd', `${COOLDOWN}ms`);
  el.act.classList.remove('cooling'); void el.act.offsetWidth; el.act.classList.add('cooling');
  setTimeout(() => { cooling = false; el.act.classList.remove('cooling'); }, COOLDOWN);
}
el.act.addEventListener('click', toggle);
const showLog = (v) => { el.log.hidden = !v; el.open.setAttribute('aria-expanded', String(v)); };
el.open.addEventListener('click', () => showLog(el.log.hidden));
el.close.addEventListener('click', () => showLog(false));
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') showLog(false);
  if (e.code === 'Space' && document.activeElement === document.body) { e.preventDefault(); toggle(); }
});
addEventListener('storage', (e) => { if (e.key === KEY) { Object.assign(state, load()); render(); } });
setInterval(render, 30000);
render();

/* ================================================================ texturas procedurales */
function noiseCanvas(size, { octaves = 5, base = 128, amp = 120, stretch = [1, 1], seed = 1 } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const grids = [];
  for (let o = 0; o < octaves; o++) {
    const n = 4 << o, grid = new Float32Array((n + 1) * (n + 1));
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    for (let k = 0; k <= n; k++) { grid[k * (n + 1) + n] = grid[k * (n + 1)]; grid[n * (n + 1) + k] = grid[k]; }
    grids.push({ n, grid });
  }
  const sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, w = 1, tw = 0;
    for (const { n, grid } of grids) {
      const fx = ((x / size) * n * stretch[0]) % n, fy = ((y / size) * n * stretch[1]) % n;
      const ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy), r = n + 1;
      const a = grid[iy * r + ix], b = grid[iy * r + ix + 1], c2 = grid[(iy + 1) * r + ix], d = grid[(iy + 1) * r + ix + 1];
      v += (a + (b - a) * tx + (c2 - a) * ty + (a - b - c2 + d) * tx * ty) * w; tw += w; w *= 0.55;
    }
    const q = base + (v / tw - 0.5) * 2 * amp, i = (y * size + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = q; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
function heightToNormal(src, strength = 2) {
  const w = src.width, h = src.height, d = src.getContext('2d').getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const og = out.getContext('2d'), img = og.createImageData(w, h);
  const H = (x, y) => d[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  og.putImageData(img, 0, 0);
  return out;
}
const tex = (canvas, repeat = 1) => {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 8;
  return t;
};
const plasterH = noiseCanvas(256, { octaves: 6, amp: 110, seed: 11 });
const brushH = noiseCanvas(256, { octaves: 5, amp: 90, stretch: [1, 10], seed: 5 });
const floorH = noiseCanvas(256, { octaves: 6, amp: 70, seed: 23 });

/* ================================================================ render */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0d0c0b');
scene.fog = new THREE.Fog('#0d0c0b', 7, 16);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.18;

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
const aim = new THREE.Vector3(0.05, 1.16, 0);

/* ---------------------------------------------------------------- medidas (metros) */
const DW = 0.92, DH = 2.1, WALL_T = 0.2;
const WARM = new THREE.Color('#ffc98f');

/* ---------------------------------------------------------------- pared con hueco */
const wallShape = new THREE.Shape();
wallShape.moveTo(-6, 0); wallShape.lineTo(6, 0); wallShape.lineTo(6, 4.5); wallShape.lineTo(-6, 4.5); wallShape.closePath();
const hole = new THREE.Path();
hole.moveTo(-DW / 2, 0); hole.lineTo(-DW / 2, DH); hole.lineTo(DW / 2, DH); hole.lineTo(DW / 2, 0); hole.closePath();
wallShape.holes.push(hole);
const plaster = new THREE.MeshStandardMaterial({
  color: '#45403a', roughness: 0.94, metalness: 0,
  normalMap: tex(heightToNormal(plasterH, 1.0), 9), normalScale: new THREE.Vector2(0.09, 0.09),
});
const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(wallShape, { depth: WALL_T, bevelEnabled: false }), plaster);
wall.position.z = -WALL_T; wall.receiveShadow = true; wall.castShadow = true; scene.add(wall);

/* ---------------------------------------------------------------- suelo */
const concrete = new THREE.MeshStandardMaterial({
  color: '#2c2926', roughness: 0.62, metalness: 0,
  roughnessMap: tex(floorH, 5), normalMap: tex(heightToNormal(floorH, 1.2), 5), normalScale: new THREE.Vector2(0.3, 0.3),
});
const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), concrete);
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

/* ---------------------------------------------------------------- habitación iluminada detrás */
const roomWallMat = new THREE.MeshStandardMaterial({ color: '#d9c9b2', roughness: 0.9, emissive: WARM, emissiveIntensity: 0 });
const back = new THREE.Mesh(new THREE.PlaneGeometry(6, 4.5), roomWallMat);
back.position.set(0, 2.25, -3.4); scene.add(back);
for (const x of [-1.6, 1.6]) {
  const side = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 4.5), roomWallMat);
  side.position.set(x, 2.25, -1.7 - WALL_T / 2); side.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; side.receiveShadow = true; scene.add(side);
}
let lightK = 1;
const roomLight = new THREE.SpotLight(WARM, 0, 9, 0.62, 0.55, 1.3);
roomLight.position.set(0.15, 2.15, -2.9);
roomLight.target.position.set(0.25, 0, 2.6);
roomLight.castShadow = true; roomLight.shadow.mapSize.set(2048, 2048); roomLight.shadow.radius = 6; roomLight.shadow.blurSamples = 16;
roomLight.shadow.bias = -0.0004; roomLight.shadow.camera.near = 0.2; roomLight.shadow.camera.far = 9;
scene.add(roomLight, roomLight.target);
const roomFill = new THREE.PointLight(WARM, 0, 4, 2); roomFill.position.set(0, 1.6, -1.6); scene.add(roomFill);

/* ---------------------------------------------------------------- luz exterior */
const key = new THREE.SpotLight('#cdd6e6', 26, 14, 0.5, 1, 1.6);
key.position.set(-3.2, 4.2, 3.4); key.target.position.set(0.1, 0.9, 0);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 10; key.shadow.blurSamples = 20; key.shadow.bias = -0.0003;
scene.add(key, key.target);
scene.add(new THREE.HemisphereLight('#7d8aa3', '#1a1612', 0.22));

/* ---------------------------------------------------------------- marco (tapajuntas) */
const trimMat = new THREE.MeshPhysicalMaterial({ color: '#e7dfd2', roughness: 0.42, clearcoat: 0.2, clearcoatRoughness: 0.5 });
const box = (w, h, d, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.castShadow = b.receiveShadow = true; return b; };
const TW = 0.075, TD = 0.018;
for (const x of [-DW / 2 - TW / 2, DW / 2 + TW / 2]) { const t = box(TW, DH + TW, TD, trimMat); t.position.set(x, (DH + TW) / 2, TD / 2); scene.add(t); }
{ const t = box(DW + TW * 2, TW, TD, trimMat); t.position.set(0, DH + TW / 2, TD / 2); scene.add(t); }
for (const x of [-DW / 2 + 0.006, DW / 2 - 0.006]) { const j = box(0.012, DH, WALL_T, trimMat); j.position.set(x, DH / 2, -WALL_T / 2); scene.add(j); }
{ const j = box(DW, 0.012, WALL_T, trimMat); j.position.set(0, DH - 0.006, -WALL_T / 2); scene.add(j); }
const sill = box(DW + 0.04, 0.012, WALL_T + 0.04, new THREE.MeshStandardMaterial({ color: '#57524b', roughness: 0.5 }));
sill.position.set(0, 0.006, -WALL_T / 2); scene.add(sill);

/* ---------------------------------------------------------------- hoja de la puerta */
const LW = DW - 0.016, LH = DH - 0.022, LT = 0.042;
const paint = new THREE.MeshPhysicalMaterial({
  color: '#6e2a1c', roughness: 0.5, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.35,
  normalMap: tex(heightToNormal(brushH, 1.6), 1.4), normalScale: new THREE.Vector2(0.22, 0.22),
});
const hinge = new THREE.Group(); hinge.position.set(-DW / 2 + 0.008, 0.012, -WALL_T + 0.05); scene.add(hinge);
const leaf = new THREE.Group(); leaf.position.x = LW / 2; hinge.add(leaf);
const slab = box(LW, LH, LT, paint); slab.position.y = LH / 2; leaf.add(slab);

// cuarterones con moldura en las dos caras
function panelFrame(x, y, w, h) {
  const m = 0.022, z = LT / 2 + 0.004, g = new THREE.Group();
  const bars = [[w, m, 0, h / 2 - m / 2], [w, m, 0, -h / 2 + m / 2], [m, h - 2 * m, -w / 2 + m / 2, 0], [m, h - 2 * m, w / 2 - m / 2, 0]];
  for (const side of [1, -1]) {
    for (const [bw, bh, bx, by] of bars) { const b = box(bw, bh, 0.016, paint); b.position.set(bx, by, (z + 0.004) * side); g.add(b); }
    const inset = box(w - 2 * m - 0.03, h - 2 * m - 0.03, 0.006, paint); inset.position.set(0, 0, (LT / 2 - 0.004) * side); g.add(inset);
  }
  g.position.set(x, y, 0); leaf.add(g);
}
const PX = 0.12, pw = LW - PX * 2;
panelFrame(0, LH - 0.12 - 0.42, pw, 0.84);
panelFrame(0, 0.16 + 0.5, pw, 1.0);

// herrajes de latón
const brass = new THREE.MeshPhysicalMaterial({ color: '#c8a15c', metalness: 1, roughness: 0.28, clearcoat: 0.4 });
const hw = new THREE.Group(); hw.position.set(LW / 2 - 0.085, 1.02, 0); leaf.add(hw);
for (const side of [1, -1]) {
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.012, 40), brass);
  rose.rotation.x = Math.PI / 2; rose.position.z = (LT / 2 + 0.006) * side; rose.castShadow = true; hw.add(rose);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, (LT / 2 + 0.01) * side), new THREE.Vector3(0, 0, (LT / 2 + 0.05) * side),
    new THREE.Vector3(-0.04, 0, (LT / 2 + 0.062) * side), new THREE.Vector3(-0.13, -0.004, (LT / 2 + 0.06) * side),
  ]);
  const lever = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.0085, 16), brass); lever.castShadow = true; hw.add(lever);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.07, 0.006), brass);
  plate.position.set(0, -0.11, (LT / 2 + 0.003) * side); hw.add(plate);
  const keyhole = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.022, 0.002), new THREE.MeshBasicMaterial({ color: '#120d08' }));
  keyhole.position.set(0, -0.112, (LT / 2 + 0.0065) * side); hw.add(keyhole);
}
for (const y of [0.22, LH - 0.22]) {
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 16), brass);
  h.position.set(-LW / 2 - 0.002, y, 0); leaf.add(h);
}

/* ---------------------------------------------------------------- luz que se escapa */
const beamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uOpen: { value: 0 }, uTime: { value: 0 }, uColor: { value: WARM } },
  vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform float uOpen, uTime; uniform vec3 uColor; varying vec3 vP;
    float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
    void main(){ float z = clamp(vP.z / 2.4, 0., 1.);
      float a = pow(1. - z, 2.4) * (1. - smoothstep(.2, 2.1, vP.y));
      float side = 1. - smoothstep(.0, .35, abs(vP.x - .1 - vP.z * .12) - .32 - vP.z * .1);
      float grain = .9 + .1 * h(floor(vP * 60.) + floor(uTime * 8.));
      gl_FragColor = vec4(uColor, a * side * grain * .07 * uOpen); }`,
});
const beamGeo = new THREE.BufferGeometry();
{
  const top = DH, w = DW / 2;
  const v = [
    -w, 0, 0, w, 0, 0, w, top, 0, -w, top, 0,
    -w - 0.1, 0, 2.4, w + 0.6, 0, 2.4, w + 0.5, 0.04, 2.4, -w, 0.04, 2.4,
  ];
  beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  beamGeo.setIndex([0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 3, 0, 4, 3, 4, 7, 2, 3, 7, 2, 7, 6]);
}
const beam = new THREE.Mesh(beamGeo, beamMat); beam.renderOrder = 2; scene.add(beam);

const leakMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uAmt: { value: 1 }, uColor: { value: WARM } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform float uAmt; uniform vec3 uColor; varying vec2 vUv;
    void main(){ float a = pow(1. - vUv.y, 3.) * smoothstep(0., .25, vUv.x) * smoothstep(1., .75, vUv.x);
      gl_FragColor = vec4(uColor, a * .5 * uAmt); }`,
});
const leak = new THREE.Mesh(new THREE.PlaneGeometry(DW * 1.25, 0.55), leakMat);
leak.rotation.x = -Math.PI / 2; leak.position.set(0, 0.002, 0.27); scene.add(leak);

// polvo en suspensión dentro del haz
const DN = 170, dust = new Float32Array(DN * 3), dseed = new Float32Array(DN);
for (let i = 0; i < DN; i++) { dust.set([(Math.random() - 0.5) * 0.9 + 0.12, Math.random() * 2.0, Math.random() * 1.8], i * 3); dseed[i] = Math.random(); }
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
dustGeo.setAttribute('seed', new THREE.BufferAttribute(dseed, 1));
const dustMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uColor: { value: WARM } },
  vertexShader: `attribute float seed; uniform float uTime; varying float vA; varying float vZ;
    void main(){ vec3 p = position; p.x += sin(uTime * .2 + seed * 30.) * .06; p.y = mod(p.y + uTime * (.02 + seed * .03), 2.1);
      p.z += cos(uTime * .17 + seed * 20.) * .05; vZ = p.z;
      vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
      gl_PointSize = (1. + seed * 1.5) * (3.2 / -mv.z) * 3.2; vA = .3 + .7 * fract(seed * 13.7 + uTime * .05); }`,
  fragmentShader: `uniform float uOpen; uniform vec3 uColor; varying float vA; varying float vZ;
    void main(){ float d = length(gl_PointCoord - .5); if (d > .5) discard;
      float inBeam = 1. - smoothstep(.9, 1.8, vZ);
      gl_FragColor = vec4(uColor, smoothstep(.5, 0., d) * vA * .32 * uOpen * inBeam); }`,
});
const dustPts = new THREE.Points(dustGeo, dustMat); dustPts.frustumCulled = false; scene.add(dustPts);

/* ---------------------------------------------------------------- posproceso: bloom suave, grano y viñeta */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.85, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const film = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main(){ vec2 c = vUv - .5; float vig = smoothstep(.95, .25, length(c * vec2(uRes.x / uRes.y, 1.) * .9));
      vec3 col = texture2D(tDiffuse, vUv).rgb * mix(.55, 1., vig);
      col += (h(vUv * uRes) - .5) * .045;
      gl_FragColor = vec4(col, 1.); }`,
});
composer.addPass(film);

/* ---------------------------------------------------------------- encuadre */
const base = new THREE.Vector3();
function resize() {
  const w = innerWidth, h = innerHeight, portrait = w / h < 0.85; lightK = portrait ? 0.45 : 1;
  renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
  film.uniforms.uRes.value.set(w, h);
  camera.aspect = w / h;
  camera.fov = portrait ? 44 : 32;
  base.set(portrait ? 0.9 : 1.35, portrait ? 1.25 : 1.12, portrait ? 4.9 : 4.5);
  // escritorio: la puerta a la derecha y el texto a la izquierda. Móvil: la puerta arriba
  if (portrait) camera.setViewOffset(w, h, 0, h * 0.14, w, h);
  else camera.setViewOffset(w, h, -w * 0.16, 0, w, h);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

/* ---------------------------------------------------------------- interacción */
const look = new THREE.Vector2(), lookS = new THREE.Vector2();
addEventListener('pointermove', (e) => look.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5));
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const hit = new THREE.Mesh(new THREE.PlaneGeometry(DW + 0.3, DH + 0.2), new THREE.MeshBasicMaterial({ visible: false }));
hit.position.set(0, DH / 2, 0.03); scene.add(hit);
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  if (ray.intersectObjects([hit, leaf], true).length) toggle();
});

/* ---------------------------------------------------------------- animación */
let open = state.open ? 1 : 0, vel = 0, kick = 0, last = performance.now();
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
function loop(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  const t = now / 1000;
  // muelle amortiguado: la puerta se abre con peso y rebota un poco al cerrarse
  const goal = state.open ? 1 : 0;
  vel += ((goal - open) * 22 - vel * 6.2) * dt; open += vel * dt;
  if (!state.open && open < 0) { open = 0; vel = -vel * 0.18; }
  kick = Math.max(0, kick - dt * 1.6);
  const o = Math.max(0, Math.min(1.05, open));

  hinge.rotation.y = o * 1.32;
  roomLight.intensity = (6 + o * 70) * lightK;
  roomFill.intensity = 0.4 + o * 5;
  roomWallMat.emissiveIntensity = 0.05 + o * 0.45;
  beamMat.uniforms.uOpen.value = o * lightK; beamMat.uniforms.uTime.value = t;
  dustMat.uniforms.uOpen.value = o; dustMat.uniforms.uTime.value = t;
  leakMat.uniforms.uAmt.value = Math.max(0, 1 - o * 3) * (0.85 + Math.sin(t * 1.7) * 0.05);
  key.intensity = 26 - o * 8;
  film.uniforms.uTime.value = t % 100;

  const k = reduce ? 0 : 1;
  lookS.lerp(look, 0.05);
  camera.position.set(
    base.x + lookS.x * 0.35 * k + Math.sin(t * 0.13) * 0.06 * k,
    base.y - lookS.y * 0.18 * k + Math.sin(t * 0.21) * 0.02 * k,
    base.z + kick * 0.04,
  );
  camera.lookAt(aim);
  composer.render();
  requestAnimationFrame(loop);
}
requestAnimationFrame((n) => { last = n; loop(n); requestAnimationFrame(() => el.veil.classList.add('off')); });

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
window.__qd = { toggle, state };
