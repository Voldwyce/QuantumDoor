/* Quantum Door: estado, interfaz y escenas (skins) intercambiables. */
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


/* ================================================================ escenas */
const SKINS = [
  { id: 'galaxia', name: 'Galaxia' },
  { id: 'ruinas', name: 'Ruinas' },
  { id: 'habitacion', name: 'Habitación' },
];
const SKIN_KEY = 'quantumdoor_skin';
let skinId = new URLSearchParams(location.search).get('skin');
if (!SKINS.some((s) => s.id === skinId)) { try { skinId = localStorage.getItem(SKIN_KEY); } catch (e) { skinId = null; } }
if (!SKINS.some((s) => s.id === skinId)) skinId = SKINS[0].id;

const skinNav = $('skins');
skinNav.innerHTML = SKINS.map((s) => `<button type="button" data-skin="${s.id}">${s.name}</button>`).join('');
skinNav.addEventListener('click', (e) => { const b = e.target.closest('button[data-skin]'); if (b) useSkin(b.dataset.skin); });

let view = null, canvas = null, loading = null;
const look = new Float32Array(2);
const lookV = { x: 0, y: 0 };
addEventListener('pointermove', (e) => { lookV.x = e.clientX / innerWidth - 0.5; lookV.y = e.clientY / innerHeight - 0.5; });

async function useSkin(id, first = false) {
  if (!first && id === skinId && view) return;
  skinId = id;
  try { localStorage.setItem(SKIN_KEY, id); } catch (e) { /* modo privado */ }
  for (const b of skinNav.children) b.setAttribute('aria-pressed', String(b.dataset.skin === id));
  const job = (loading = Symbol(id));
  if (!first) { el.veil.classList.remove('off'); await new Promise((r) => setTimeout(r, 450)); }
  const mod = await import(`./scenes/${id}.js`);
  if (job !== loading) return;
  view?.dispose(); canvas?.remove();
  canvas = document.createElement('canvas');
  canvas.className = 'scene';
  canvas.setAttribute('aria-label', 'Puerta. Haz clic en ella para cambiar su estado.');
  document.body.prepend(canvas);
  view = await mod.mount(canvas);
  if (job !== loading) return;
  document.body.dataset.theme = view.theme || 'dark';
  document.body.dataset.skin = id;
  canvas.addEventListener('click', (e) => { if (view.pick(e.clientX, e.clientY)) toggle(); });
  requestAnimationFrame(() => requestAnimationFrame(() => el.veil.classList.add('off')));
}
addEventListener('resize', () => view?.resize());

/* ---------------------------------------------------------------- animación común */
let open = state.open ? 1 : 0, vel = 0, kick = 0, last = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  const t = now / 1000;
  // muelle amortiguado: la puerta se abre con peso y rebota un poco al cerrarse
  const goal = state.open ? 1 : 0;
  vel += ((goal - open) * 22 - vel * 6.2) * dt; open += vel * dt;
  if (!state.open && open < 0) { open = 0; vel = -vel * 0.18; }
  kick = Math.max(0, kick - dt * 1.6);
  const o = Math.max(0, Math.min(1.05, open));
  view?.update(o, t, lookV, kick, dt);
  requestAnimationFrame(loop);
}
useSkin(skinId, true).then(() => requestAnimationFrame((n) => { last = n; loop(n); }));

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
window.__qd = { toggle, state, useSkin };
