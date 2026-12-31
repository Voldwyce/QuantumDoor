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
  if (e.code === 'Space' && !galOpen && document.activeElement === document.body) { e.preventDefault(); toggle(); }
});
addEventListener('storage', (e) => { if (e.key === KEY) { Object.assign(state, load()); render(); } });
setInterval(render, 30000);
render();


/* ================================================================ escenas */
const SKINS = [
  { id: 'galaxia', name: 'Galaxia', to: 'Al otro lado, una tarde de verano' },
  { id: 'ruinas', name: 'Ruinas', to: 'Al otro lado, una galaxia' },
  { id: 'dunas', name: 'Dunas', to: 'Al otro lado, el fondo del mar' },
  { id: 'mar', name: 'Mar', to: 'Al otro lado, el desierto' },
  { id: 'habitacion', name: 'Habitación', to: 'Al otro lado, un cuarto con sol' },
];
const SKIN_KEY = 'quantumdoor_skin';
let skinId = new URLSearchParams(location.search).get('skin');
if (!SKINS.some((s) => s.id === skinId)) { try { skinId = localStorage.getItem(SKIN_KEY); } catch (e) { skinId = null; } }
if (!SKINS.some((s) => s.id === skinId)) skinId = SKINS[0].id;

/* ---------------------------------------------------------------- galería: una puerta por panel; al acercarse se abre */
const gal = $('gallery'), galBtn = $('galleryBtn'), galList = $('galleryList');
galList.innerHTML = SKINS.map((k, i) => `<li><button type="button" data-skin="${k.id}" style="--i:${i}">
  <span class="shots"><img data-src="assets/gallery/${k.id}-cerrada.webp" alt="" /><img class="on" data-src="assets/gallery/${k.id}-abierta.webp" alt="" /></span>
  <span class="cap"><small>${String(i + 1).padStart(2, '0')}</small><strong>${k.name}</strong><em>${k.to}</em></span></button></li>`).join('');
const galItems = [...galList.querySelectorAll('button')];
let galOpen = false, galTimer = 0, galAt = 0;
function gallery(v) {
  if (v === galOpen) return;
  galOpen = v; galAt = performance.now(); clearTimeout(galTimer); galBtn.setAttribute('aria-expanded', String(v));
  if (v) {
    galList.querySelectorAll('img[data-src]').forEach((i) => { i.src = i.dataset.src; i.removeAttribute('data-src'); });
    gal.hidden = false; void gal.offsetWidth; gal.classList.add('in'); showLog(false);
    (galItems.find((b) => b.dataset.skin === skinId) || galItems[0]).focus({ preventScroll: true });
  } else { gal.classList.remove('in'); galTimer = setTimeout(() => { gal.hidden = true; }, 500); galBtn.focus({ preventScroll: true }); galBtn.blur(); }
}
galBtn.addEventListener('click', () => gallery(!galOpen));
$('galleryClose').addEventListener('click', () => gallery(false));
galList.addEventListener('click', (e) => { const b = e.target.closest('button[data-skin]'); if (b) { useSkin(b.dataset.skin); gallery(false); } });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && galOpen) return gallery(false);
  if (e.key.toLowerCase() === 'g' && !e.ctrlKey && !e.metaKey && !e.altKey) return gallery(!galOpen);
  if (!galOpen) return;
  const i = galItems.indexOf(document.activeElement), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (d) { e.preventDefault(); galItems[(i + d + galItems.length) % galItems.length].focus(); }
  if (e.key === 'Tab') { const all = [$('galleryClose'), ...galItems], k = all.indexOf(document.activeElement); e.preventDefault(); all[(k + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus(); }
});

let view = null, canvas = null, loading = null, ready = false;
const STILL = new URLSearchParams(location.search).has('still');       // fotograma fijo para capturas
const lookV = { x: 0, y: 0 };
addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; lookV.x = e.clientX / innerWidth - 0.5; lookV.y = e.clientY / innerHeight - 0.5; });

async function useSkin(id, first = false, force = false) {
  if (!first && !force && id === skinId && view) return;
  skinId = id;
  try { localStorage.setItem(SKIN_KEY, id); } catch (e) { /* modo privado */ }
  $('sceneName').textContent = SKINS.find((k) => k.id === id).name;
  for (const b of galItems) b.setAttribute('aria-current', String(b.dataset.skin === id));
  const job = (loading = Symbol(id));
  el.veil.classList.remove('off');
  if (!first) await new Promise((r) => setTimeout(r, 420));
  try {
    const mod = await import(`./scenes/${id}.js`);
    if (job !== loading) return;
    const old = view, oldCanvas = canvas; view = null; old?.dispose(); oldCanvas?.remove();
    const c = document.createElement('canvas');
    c.className = 'scene'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Una puerta. Tócala para cambiar su estado.');
    document.body.prepend(c);
    const v = await mod.mount(c);
    if (job !== loading) { v.dispose(); c.remove(); return; }
    canvas = c; view = v;
  } catch (e) {
    // sin WebGL 2 la aplicación sigue funcionando: solo se pierde la escena
    console.error(e); document.body.classList.add('flat');
  }
  document.body.dataset.theme = view?.theme || 'dark';
  document.body.dataset.skin = id;
  canvas?.addEventListener('click', (e) => { if (view?.pick(e.clientX, e.clientY)) toggle(); });
  canvas?.addEventListener('pointermove', (e) => { canvas.style.cursor = view?.pick(e.clientX, e.clientY) ? 'pointer' : 'default'; });
  if (!STILL) { view?.update(open, performance.now() / 1000, lookV, 0, 0); collapse(); }
  ready = true;
  requestAnimationFrame(() => requestAnimationFrame(() => el.veil.classList.add('off')));
}
addEventListener('resize', () => view?.resize());
addEventListener('qd-slow', async () => { (await import('./scenes/engine.js')).setLow(); useSkin(skinId, false, true); }, { once: true });

/* ---------------------------------------------------------------- animación común */
let open = state.open ? 1 : 0, vel = 0, kick = 0, last = performance.now(), blur = 0;
/* hasta que miras, la puerta está abierta y cerrada a la vez: al entrar duda un momento y se decide por lo que apuntaste */
function collapse() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  blur = 1; open = 0.42; vel = 0;
  document.body.classList.remove('settling'); void document.body.offsetWidth; document.body.classList.add('settling');
  setTimeout(() => document.body.classList.remove('settling'), 1900);
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.033, (now - last) / 1000), real = (now - last) / 1000; last = now;
  const t = now / 1000;
  blur = Math.max(0, blur - dt / 1.15);
  if (blur > 0) {
    open = 0.40 + Math.sin(t * 5.2) * 0.10 * blur; vel = 0;
  } else {
    // muelle amortiguado: la puerta se mueve con peso y rebota un poco al cerrarse
    vel += ((state.open ? 1 : 0) - open) * 20 * dt - vel * 5.6 * dt; open += vel * dt;
    if (open < 0) { open = 0; vel = Math.abs(vel) < 0.12 ? 0 : -vel * 0.16; }
  }
  kick = Math.max(0, kick - dt * 1.6);
  if (!document.hidden && !(galOpen && gal.classList.contains('in') && now - galAt > 700)) view?.update(Math.min(1.06, open), t, lookV, kick, real);
}
useSkin(skinId, true).then(() => { if (!STILL) requestAnimationFrame((n) => { last = n; loop(n); }); });

if ('serviceWorker' in navigator && !STILL) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
window.__qd = {
  toggle, state, useSkin, get ready() { return ready && !!view; }, stats: () => view?.stats?.(),
  frame(o, t, k = 0) { state.open = o > 0.5; render(); view.update(o, t, lookV, k, 0); el.veil.style.display = 'none'; },
  still(o, t = 8, k = '') { state.open = o > 0.5; state.ts = Date.now() - (state.open ? 4 : 134) * 60000; state.total = state.open ? 128 : 127; render(); if (k) view.update(o, t - 0.9, lookV, 0, 0), view.update(o, t - 0.9, lookV, 1, 0); view.update(o, t, lookV, 0, 0); view.update(o, t, lookV, 0, 0); el.veil.style.display = 'none'; },
};
