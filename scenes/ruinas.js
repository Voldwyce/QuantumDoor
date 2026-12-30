import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeRenderer, makePipeline, stage, screenBox, disposeScene, loadTex, bakeTerrain, focusGrid, rng, HIGH } from './engine.js';
import { NOISE, SUMMER, SUN, skyMesh, envFrom } from './worlds.js';
import { makeDoor, makePortal, woodMaterial, patch, BUMP, W, H } from './door.js';
import { makeWater } from './water.js';

/* Skin «Ruinas»: una tarde de verano en un claustro hundido. Agua somera, sillares con musgo, hierba y flores.
   Al abrir la puerta, al otro lado es de noche y hay una galaxia. */

const DOOR = new THREE.Vector3(1.0, 0.13, 0), REG = { x0: -30, z0: -44, size: 60 };
/* islas de hierba: x, z, radio. El resto es agua de un palmo sobre un suelo de losas */
const ISLES = [[-5.4, -2.2, 2.6], [-8.2, .4, 2.6], [-2.6, -5.2, 2.0], [4.9, -2.2, 2.4], [6.6, .4, 2.0], [-1.6, -8.5, 3.0], [3.4, -9.5, 3.4], [-8.5, -9, 4], [10, -7, 4.2], [-2.6, 4.6, .8], [3.7, 3.9, .75], [-14, -4, 4], [15, -3, 4], [-4.7, 3.2, 1.0]];
const TERRAIN = /* glsl */`
  vec3 nl(vec2 p){ return textureLod(tNoise, p, 0.).rgb; }
  vec4 terrain(vec2 p){
    vec3 a = nl(p * .05), b = nl(p * .21); float h = -1.;
    ${ISLES.map(([x, z, r]) => `h = max(h, 1. - length((p - vec2(${x.toFixed(1)}, ${z.toFixed(1)})) * vec2(1., 1.25)) / ${r.toFixed(2)});`).join('\n    ')}
    h += (a.r - .5) * .55 + (b.r - .5) * .22; h = max(h, smoothstep(-15., -30., p.y) * .9 + (a.g - .5) * .5 - .1);
    float isl = smoothstep(-.10, .55, h); float y = mix(-.30 - .10 * a.r, .30 + .22 * b.r, isl); y -= smoothstep(2.0, .9, length((p - vec2(1., .5)) * vec2(1., .9))) * .12 * (1. - isl);
    return vec4(y, isl, a.g, b.g); }`;

export async function mount(canvas) {
  const [noise, stoneT, rock, wood, clouds, galaxy, nebula] = await Promise.all([loadTex('noise'), loadTex('stone'), loadTex('rock'), loadTex('wood'), loadTex('clouds', { repeat: false, mip: false }), loadTex('galaxy', { repeat: false }), loadTex('nebula', { repeat: false })]);
  const renderer = makeRenderer(canvas, { shadows: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120), R = rng(41);
  camera.layers.enable(1);
  const T = { uTime: { value: 0 }, tNoise: { value: noise } }, summer = { ...T, tClouds: { value: clouds } };
  const ter = bakeTerrain(renderer, TERRAIN, { ...REG, res: 1024, noise });
  const shared = { ...summer, tTer: { value: ter.tex }, uReg: { value: ter.reg }, tStone: { value: stoneT }, tRock: { value: rock }, uDoor: { value: DOOR }, uKickT: { value: -99 }, uOpen: { value: 0 } };
  scene.add(skyMesh('summer', summer));
  const env = envFrom(renderer, 'summer', summer, '#54702c'); scene.environment = env.texture; scene.environmentIntensity = .62;
  const TER = 'uniform sampler2D tTer; uniform vec3 uReg; vec4 ter(vec2 p){ return texture2D(tTer, (p - uReg.xy) / uReg.z); }';

  /* ---------------------------------------------------------------- suelo: losas hundidas y tierra con hierba */
  const std = (o = {}) => new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1, metalness: 0, ...o });
  const gMat = patch(std(), { key: 'ground', uniforms: shared, vPars: `uniform sampler2D tTer; uniform vec3 uReg; varying vec3 vP;`, vMain: 'transformed.y = texture2D(tTer, (position.xz - uReg.xy) / uReg.z).r; vP = transformed;',
    fPars: `varying vec3 vP; uniform float uTime, uOpen; uniform vec3 uDoor; ${NOISE} uniform sampler2D tStone; ${TER} vec3 gK; float gI, gJ;
      float flags(vec2 p, out vec2 id){ vec2 q = p / vec2(1.15, .78); q.x += .5 * mod(floor(q.y), 2.) + hash1(vec2(floor(q.y), 3.)) * .3; id = floor(q); vec2 f = abs(fract(q) - .5); vec2 e = (.5 - f) * vec2(1.15, .78); return min(e.x, e.y); }`,
    color: `vec2 p = vP.xz; vec4 t = ter(p); vec2 id; float e = flags(p + (nz(p * .21).rg - .5) * .10, id); vec2 hs = hash2(id + 9.); gK = texture2D(tStone, p * .55 + hs * 5.).rgb; vec3 nn = nz(p * .16), n2 = nz(p * .9); gI = smoothstep(.16, .42, t.g + (n2.g - .5) * .2);
      gJ = smoothstep(.012, .040, e + (n2.g - .5) * .03); vec3 st = mix(vec3(.30, .29, .25), vec3(.52, .50, .43), gK.b) * (.72 + .45 * hs.x); st = mix(st, vec3(.12, .20, .09), smoothstep(.45, .75, nn.r + (1. - gK.b) * .25) * .75); st = mix(vec3(.05, .075, .035), st, gJ);
      vec3 gr = mix(vec3(.045, .085, .018), vec3(.12, .19, .04), n2.r); diffuseColor.rgb = mix(st, gr, gI);
      // cáusticas: el sol concentrado por las ondas en el fondo
      float dep = max(-vP.y, 0.); float ca = abs(nz(p * .31 + uTime * .013).b - nz(p * .37 - uTime * .012 + .4).b); float cs = pow(clamp(1. - ca * 3., 0., 1.), 4.) * smoothstep(.02, .12, dep); diffuseColor.rgb *= 1. + cs * 1.9;`,
    rough: 'roughnessFactor = .9;', normal: `{ float x = ${(REG.size / 1024).toFixed(4)}; vec2 p2 = vP.xz; vec3 wn = normalize(vec3(ter(p2 - vec2(x, 0.)).r - ter(p2 + vec2(x, 0.)).r, 2. * x, ter(p2 - vec2(0., x)).r - ter(p2 + vec2(0., x)).r)); vec2 b = (gK.rg * 2. - 1.) * (1. - gI) * .9; normal = normalize((viewMatrix * vec4(normalize(wn + vec3(b.x, 0., b.y)), 0.)).xyz); }`,
    emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.55, .34, 1.) * uOpen * 1.4 * exp(-length(vP - uDoor) * .7) * step(0., vP.z + .2);' });
  const gg = focusGrid(ter.reg, .5, 2.5, HIGH ? 240 : 150, 1.6); { const n = new Float32Array(gg.attributes.position.count * 3); for (let i = 1; i < n.length; i += 3) n[i] = 1; gg.setAttribute('normal', new THREE.BufferAttribute(n, 3)); }
  const ground = new THREE.Mesh(gg, gMat); ground.receiveShadow = true; ground.frustumCulled = false; scene.add(ground);

  /* ---------------------------------------------------------------- sillares: un cubo redondeado, desportillado en el sombreador */
  const sU = { ...shared };
  const stonePatch = (fol) => ({ key: 'stone', uniforms: sU, vPars: `attribute vec4 aR; varying vec3 vWP, vWN; varying vec4 vR; uniform sampler2D tNoise;`,
    vMain: `{ vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vec3 lp = position * sc; vec3 ee = sc * .5 - abs(lp); float ed = min(max(ee.x, ee.y), min(max(ee.y, ee.z), max(ee.x, ee.z)));
      float n = textureLod(tNoise, lp.xy * .9 + lp.z * .7 + aR.xy * 7., 0.).r, n2 = textureLod(tNoise, lp.zy * .5 + aR.zw * 5., 0.).r; float chip = smoothstep(.56, .80, n) * smoothstep(.16, .0, ed) * .085 + smoothstep(.10, 0., ed) * .012 + (n2 - .5) * .03; transformed -= normal * chip / sc; }
      vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.); vWP = wp.xyz; vWN = normalize(mat3(modelMatrix * instanceMatrix) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)))); vR = aR;`,
    fPars: `varying vec3 vWP, vWN; varying vec4 vR; uniform sampler2D tStone; uniform vec3 uDoor; uniform float uOpen; ${NOISE} ${BUMP} vec3 sK; vec2 sUv; float sM;`,
    color: `vec3 A = abs(normalize(vWN)); vec2 q = A.y > max(A.x, A.z) ? vWP.xz : A.x > A.z ? vWP.zy : vWP.xy; sUv = q * .8 + vR.xy * 9.; sK = texture2D(tStone, sUv).rgb; vec3 n1 = nz(q * .33 + vR.z), n2 = nz(q * 1.6), n3 = nz(vWP.xz * .11 + vWP.y * .13);
      vec3 st = mix(vec3(.235, .215, .175), vec3(.60, .56, .47), sK.b * .75 + n1.r * .35) * (.80 + .36 * vR.w); st = mix(st, st * vec3(1.12, .93, .70), smoothstep(.5, .8, n1.g) * .6); st *= 1. - .45 * smoothstep(.55, .85, nz(vec2(q.x * .9, q.y * .12) + vR.x).g) * (1. - A.y);     // chorretones
      st = mix(st, vec3(.70, .69, .58), smoothstep(.74, .80, n2.g) * .55);                                             // líquenes
      float up = normalize(vWN).y; sM = smoothstep(.42, .64, up * .42 + n3.r * .34 + n2.r * .30 + (1. - sK.b) * .10 + smoothstep(.75, .0, vWP.y) * .22 - .02);
      vec3 mo = mix(vec3(.055, .11, .015), vec3(.26, .36, .05), n2.g * .7 + sK.b * .3); st = mix(st, mo, sM); float wet = smoothstep(.20 + .10 * n1.r, .02, vWP.y); st *= mix(1., .42, wet); diffuseColor.rgb = st;`,
    rough: 'roughnessFactor = mix(mix(.88, 1., sM), .35, smoothstep(.20, .02, vWP.y) * (1. - sM));',
    normal: 'normal = bumpN(normal, -vViewPosition, sUv, sK.rg * 2. - 1., mix(1.1, .8, sM)); { vec2 m = nz(sUv * 2.3).rg - nz(sUv * 2.3 + .012).rg; normal = bumpN(normal, -vViewPosition, sUv, m * 7., sM); }',
    emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.55, .34, 1.) * uOpen * 1.5 * exp(-length(vWP - uDoor - vec3(0., 1., .5)) * .8);' });
  const sMat = patch(std(), stonePatch());
  const boxes = [], drums = [], V3 = (x, y, z) => new THREE.Vector3(x, y, z), Q = new THREE.Quaternion(), E = new THREE.Euler(), rr = (a) => (R() - .5) * 2 * a;
  const put = (list, x, y, z, sx, sy, sz, ry = 0, rz = 0, rx = 0) => list.push([V3(x, y, z), new THREE.Quaternion().setFromEuler(E.set(rx, ry, rz, 'YXZ')), V3(sx, sy, sz)]);
  const G = (x, z) => ter.at(x, z);
  // columna de tambores con basa y, si llega arriba, capitel
  const column = (x, z, h, cap = false, r = .27) => { let y = G(x, z) - .25; put(boxes, x, y + .28, z, r * 3.1, .26, r * 3.1, rr(.04)); put(drums, x, y + .47, z, r * 1.28, .12, r * 1.28); y += .52;
    const top = y + h; while (y < top - .05) { const k = Math.min(.40 + R() * .22, top - y); put(drums, x + rr(.008), y + k / 2, z + rr(.008), r, k - .008, r, R() * 6); y += k; }
    if (cap) { put(drums, x, y + .05, z, r * 1.18, .09, r * 1.18); put(boxes, x, y + .17, z, r * 2.7, .15, r * 2.7); put(boxes, x, y + .31, z, r * 3.2, .13, r * 3.2); return y + .375; }
    put(drums, x + rr(.03), y + .02, z, r * .82, .09, r * .84, R(), rr(.10), rr(.10)); return y; };
  // arco de medio punto con dovelas; `from`/`to` permiten dejarlo roto
  const arch = (x0, z0, x1, z1, y, from = 0, to = 1, dep = .46) => { const w = Math.hypot(x1 - x0, z1 - z0), rad = w / 2 - .02, ry = Math.atan2(-(z1 - z0), x1 - x0), n = Math.round(rad * Math.PI / .30) | 1, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    for (let i = 0; i < n; i++) { const t = (i + .5) / n; if (t < from || t > to) continue; const a = Math.PI * (1 - t), key = i === (n - 1) / 2, k = key ? .46 : .38, u = Math.cos(a) * (rad + k / 2), v = Math.sin(a) * (rad + k / 2);
      put(boxes, cx + Math.cos(ry) * u, y + v, cz - Math.sin(ry) * u, (rad + .19) * Math.PI / n - .012, k, dep + rr(.02), ry, a - Math.PI / 2 + rr(.008)); } };
  const wall = (x, z, len, h, ry, ruin = .6, dep = .44) => { let y = G(x, z) - .22, row = 0, a = -len / 2, b = len / 2; const c = Math.cos(ry), s = -Math.sin(ry); while (y < h && b - a > .35) { const k = .25 + R() * .11; let u = a + (row % 2 ? .18 : 0); while (u < b - .1) { const l = Math.min(.34 + R() * .46, b - u); if (l > .12) put(boxes, x + c * (u + l / 2), y + k / 2, z + s * (u + l / 2), l - .012, k - .010, dep + rr(.025), ry + rr(.012), rr(.008)); u += l; } y += k; row++; if (y > h * (1 - ruin)) { a += R() ** 2 * len * .34; b -= R() ** 2 * len * .30; } } };
  // claustro a la izquierda, en diagonal: los arcos se ven de frente y se pierden detrás de la puerta
  const cl = [[-6.55, -.35], [-4.70, -2.50], [-2.85, -4.65], [-1.0, -6.80], [.85, -8.95]], tops = cl.map(([x, z], i) => column(x, z, i === 4 ? 1.35 : 2.05, i < 4, .25)), ivyArch = [];
  const crown = (i, from, to, rows) => { const [x0, z0] = cl[i], [x1, z1] = cl[i + 1], y = (tops[i] + Math.min(tops[i + 1], tops[i])) / 2; const yy = i === 3 ? tops[3] : (tops[i] + tops[i + 1]) / 2; arch(x0, z0, x1, z1, yy, from, to, .48); const ry = Math.atan2(-(z1 - z0), x1 - x0), w = Math.hypot(x1 - x0, z1 - z0); ivyArch.push([x0, z0, x1, z1, yy, from, to]);
    // enjutas y remate, cada hilada más corta
    for (let r = 0; r < rows; r++) { let u = -w / 2 + R() * .5 * r; const e = w / 2 - R() * .5 * r; const yb = yy + w / 2 + .36 + r * .275; while (u < e - .15) { const l = Math.min(.36 + R() * .42, e - u); put(boxes, (x0 + x1) / 2 + Math.cos(ry) * (u + l / 2), yb + .14, (z0 + z1) / 2 - Math.sin(ry) * (u + l / 2), l - .012, .268, .50, ry + rr(.015), rr(.006)); u += l; } } 
    if (rows) for (const sd of [-1, 1]) for (let r = 0; r < 6; r++) { const yb = yy + .02 + r * .275, inner = Math.sqrt(Math.max(0, (w / 2 + .38) ** 2 - (yb + .14 - yy) ** 2)), wd = w / 2 - inner + .02; if (wd < .12) continue; const u = sd * (w / 2 - wd / 2); put(boxes, (x0 + x1) / 2 + Math.cos(ry) * u, yb + .14, (z0 + z1) / 2 - Math.sin(ry) * u, wd, .268, .46, ry); } };
  crown(0, .60, 1, 0); crown(1, 0, 1, 2); crown(2, 0, 1, 1); crown(3, 0, .42, 0);
  for (let i = 0; i < 4; i++) { const [x, z] = cl[i], ry = Math.PI / 4 + .1; put(boxes, x, tops[i] + .16, z, .60, .36, .47, ry); put(boxes, x, tops[i] + .48, z, .50, .30, .45, ry); }
  // a la derecha: muro con hueco, columnas rotas y un arco lejano
  wall(5.9, -1.1, 3.2, 1.75, -.32, .55); wall(7.7, .7, 2.2, 1.1, 1.1, .7); column(3.55, -3.4, .95); column(4.0, -6.2, 2.05, true); column(6.7, -6.6, 2.05, true); arch(4.0, -6.2, 6.7, -6.6, G(4, -6.2) + 2.70, 0, 1); column(9.4, -7.0, 1.5); wall(-9.4, -3.2, 4.2, 1.5, .5, .6); wall(1.4, -13.5, 7, .9, .04, .8); wall(-12, -12, 5, 2.0, .3, .6); wall(11.8, -11, 5, 1.8, -.3, .6);
  // piedras caídas
  for (const [x, z, s, a, b] of [[-2.55, 1.25, .46, .4, .22], [-2.15, .55, .34, 1.2, -.3], [-3.0, 2.05, .30, 2.0, .1], [3.0, 1.5, .40, .7, .25], [3.45, .75, .50, 2.2, -.12], [2.75, -1.6, .42, .2, .4], [-1.6, -2.3, .5, 1., .2], [-.9, -4.2, .42, .3, -.3], [4.4, 1.9, .34, 1.4, .3], [.2, -5.6, .46, .8, .15], [-5.6, 2.2, .5, .2, -.2]]) put(boxes, x, Math.max(G(x, z), -.24) + s * .26, z, s * 1.5, s * .74, s, a, b, rr(.25));
  { const x = -1.75, z = 2.75; put(drums, x, G(x, z) + .20, z, .26, .82, .26, .5, Math.PI / 2 - .05); }
  // escalones de la puerta y losas para llegar
  put(boxes, 1.0, -.10, .05, 2.0, .46, 1.05, -.2); put(boxes, .78, -.17, .72, 1.5, .34, .56, -.2 + rr(.02));
  for (const [x, z, a] of [[.40, 1.55, .15], [-.02, 2.35, -.1], [-.50, 3.15, .2], [-.95, 3.95, 0]]) put(boxes, x, -.13, z, .78 + R() * .16, .28, .56, a, rr(.02), rr(.02));
  const place = (geo, list) => { const im = new THREE.InstancedMesh(geo, sMat, list.length), m = new THREE.Matrix4(), a = new Float32Array(list.length * 4); list.forEach(([p, q, s], i) => { im.setMatrixAt(i, m.compose(p, q, s)); a.set([R(), R(), R(), R()], i * 4); }); geo.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; scene.add(im); return im; };
  place(new RoundedBoxGeometry(1, 1, 1, HIGH ? 6 : 4, .045), boxes); place(new THREE.CylinderGeometry(1, 1, 1, 36, 5), drums);

  /* ---------------------------------------------------------------- hierba: matas de hojas curvas, con viento y luz a través */
  const windU = { ...shared }, WIND = /* glsl */`uniform float uTime, uKickT; uniform vec3 uDoor; uniform sampler2D tNoise;
    vec2 wind(vec3 o){ float g = textureLod(tNoise, o.xz * .035 + uTime * vec2(-.030, .012), 0.).r; vec2 q = o.xz - uDoor.xz; float d = length(q), age = uTime - uKickT; float k = exp(-abs(d - age * 5.) * 1.1) * exp(-age * .9) * step(0., age);
      return vec2(1., .3) * ((g - .35) * 1.25 + sin(uTime * 2.4 + o.x * 2.1 + o.z * 1.3) * .07) + q / max(d, .2) * k * .8; }`;
  const seg = HIGH ? 5 : 3, bp = [], bi = []; for (let i = 0; i <= seg; i++) { const t = i / seg, w = .5 * Math.pow(1 - t, .7) * (.65 + .7 * t * (1 - t) * 2); bp.push(-w, t, 0, w, t, 0); if (i < seg) { const a = i * 2; bi.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } }
  const bl = new THREE.BufferGeometry(); bl.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bl.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(bp.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); bl.setIndex(bi);
  const gU = { side: THREE.DoubleSide };
  const grassMat = patch(std(gU), { key: 'grass', uniforms: windU, vPars: `attribute vec4 aS; varying float vT; varying vec4 vS; varying vec3 vWP; ${WIND}`,
    vMain: `{ vec3 o = instanceMatrix[3].xyz; float t = position.y, a = aS.x * 6.2831; vec2 f = vec2(cos(a), sin(a)); vec2 w = wind(o); vec2 l = f * (.18 + aS.y * .55) + w * .62; float b = t * t; transformed = vec3(-f.y * position.x * aS.z + l.x * b * aS.w, t * aS.w * (1. - .20 * dot(l, l) * t), f.x * position.x * aS.z + l.y * b * aS.w); vT = t; vS = aS; vWP = o + transformed; }`,
    fPars: `varying float vT; varying vec4 vS; varying vec3 vWP; uniform float uOpen; uniform vec3 uDoor; ${NOISE}`,
    color: `float pt = nz(vWP.xz * .07).r; vec3 rt = vec3(.018, .042, .008), tp = mix(vec3(.21, .38, .045), vec3(.46, .54, .08), smoothstep(.35, .75, pt * .7 + vS.y * .4)); tp = mix(tp, vec3(.58, .50, .20), step(.93, vS.y) * .8); diffuseColor.rgb = mix(rt, tp, smoothstep(.0, .85, vT)) * (.82 + .36 * vS.x);`,
    rough: 'roughnessFactor = .62;', normal: `{ vec3 gn = normalize(vec3(cos(vS.x * 6.28) * .45, 1., sin(vS.x * 6.28) * .45)); normal = normalize((viewMatrix * vec4(gn, 0.)).xyz); }`,
    emissive: `{ vec3 V = normalize(cameraPosition - vWP); float th = pow(max(dot(-V, vec3(${SUN.x.toFixed(3)}, ${SUN.y.toFixed(3)}, ${SUN.z.toFixed(3)})), 0.), 2.) + .16; totalEmissiveRadiance += diffuseColor.rgb * vec3(1.5, 1.35, .5) * th * vT * 1.5; totalEmissiveRadiance += diffuseColor.rgb * vec3(.55, .34, 1.) * uOpen * 1.6 * exp(-length(vWP - uDoor - vec3(0., .8, .5)) * .8); }` });
  const GN = HIGH ? 46000 : 15000, gm = new THREE.InstancedMesh(bl, grassMat, GN), aS = new Float32Array(GN * 4), M = new THREE.Matrix4(); let k = 0, tr = 0;
  while (k < GN && tr++ < GN * 12) { const u = R(), x = u < .62 ? rr(8.6) + .4 : rr(17), z = u < .62 ? 5.2 - R() * 10.5 : -2 - R() * 17, y = G(x, z), is = ter.at(x, z, 1); if (is < .20 + R() * .18) continue; if (Math.hypot(x - 1, (z - .2) * 1.15) < 1.25) continue;
    const cn = 3 + (R() * 5 | 0), tall = .55 + 1.0 * ter.at(x, z, 2); for (let c = 0; c < cn && k < GN; c++) { M.makeTranslation(x + rr(.07), y - .03, z + rr(.07)); gm.setMatrixAt(k, M); const far = Math.max(1, -z / 7 + .6); aS.set([R(), R(), (.013 + R() * .013) * far, (.16 + R() * .30) * tall * (is < .4 ? .8 : 1)], k * 4); k++; } }
  gm.count = k; bl.setAttribute('aS', new THREE.InstancedBufferAttribute(aS, 4)); gm.receiveShadow = true; gm.frustumCulled = false; scene.add(gm);

  /* ---------------------------------------------------------------- hojas: hiedra en los arcos, y copas del árbol */
  const lf = new THREE.BufferGeometry(); { const s = [[0, 0], [.30, .10], [.46, .42], [.26, .60], [0, 1], [-.26, .60], [-.46, .42], [-.30, .10]], p = []; for (let i = 1; i < s.length - 1; i++) for (const j of [0, i, i + 1]) p.push(s[j][0], s[j][1], -.35 * s[j][0] ** 2 - .12 * s[j][1] ** 2); lf.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); lf.computeVertexNormals(); }
  const leafMat = (key, a, b) => patch(std({ side: THREE.DoubleSide }), { key, uniforms: { ...windU, uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) } }, vPars: `attribute vec4 aN; varying vec4 vN4; varying vec3 vWP; varying float vY; ${WIND}`,
    vMain: `{ vec3 o = instanceMatrix[3].xyz; vec2 w = wind(o); float f = sin(uTime * 3.1 + aN.w * 40.) * .10; transformed.z += position.y * (f + w.x * .30); transformed.x += position.y * w.y * .25; vWP = (instanceMatrix * vec4(transformed, 1.)).xyz; vN4 = aN; vY = position.y; }`,
    fPars: 'varying vec4 vN4; varying vec3 vWP; varying float vY; uniform vec3 uA, uB; uniform float uOpen; uniform vec3 uDoor;', color: 'diffuseColor.rgb = mix(uA, uB, vN4.w) * (.78 + .30 * vY);', rough: 'roughnessFactor = .50;',
    normal: 'normal = normalize(normal * .45 + (viewMatrix * vec4(vN4.xyz, 0.)).xyz);', emissive: `{ vec3 V = normalize(cameraPosition - vWP); float th = pow(max(dot(-V, vec3(${SUN.x.toFixed(3)}, ${SUN.y.toFixed(3)}, ${SUN.z.toFixed(3)})), 0.), 2.) + .10; totalEmissiveRadiance += diffuseColor.rgb * vec3(1.5, 1.4, .4) * th * .8; }` });
  const leaves = (list, mat) => { const g = lf.clone(), im = new THREE.InstancedMesh(g, mat, list.length), a = new Float32Array(list.length * 4), q = new THREE.Quaternion(), z = V3(0, 0, 1), s = V3(1, 1, 1), up = new THREE.Quaternion(); list.forEach(([p, n, sz], i) => { q.setFromUnitVectors(z, n).multiply(up.setFromAxisAngle(z, Math.PI + rr(1.1))); im.setMatrixAt(i, M.compose(p, q, s.setScalar(sz))); a.set([n.x, n.y, n.z, R()], i * 4); }); g.setAttribute('aN', new THREE.InstancedBufferAttribute(a, 4)); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; scene.add(im); };
  const ivy = [], drape = (x, y, z, n, len, spread, face) => { for (let i = 0; i < n; i++) { let px = x + rr(spread), pz = z + rr(.24), py = y + .02; const L = len * (.35 + R()), st = Math.ceil(L / .055), side = R() < .8 ? face : -face; for (let j = 0; j < st; j++) { px += rr(.022); py -= .05; const nn = V3(rr(.5) + .15 * side, .35 + rr(.3), .8 * side).normalize(); ivy.push([V3(px + rr(.03), py, pz * .2 + (z + side * (.25 + rr(.02))) * .8), nn, .055 + R() * .05]); } } };
  // cuelga de los arcos del claustro, por la cara que mira a la cámara
  const hang = (x, y, z, nx, nz, l) => { let u = 0, py = y; const st = Math.ceil(l / .048); for (let j = 0; j < st; j++) { u += rr(.026); py -= .046; ivy.push([V3(x - nz * (u + rr(.05)) + nx * rr(.02), py, z + nx * (u + rr(.05)) + nz * rr(.02)), V3(nx + rr(.5), .38 + rr(.3), nz + rr(.5)).normalize(), .055 + R() * .055]); } };
  for (const [x0, z0, x1, z1, y, from, to] of ivyArch) { const w = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / w, nz = (x1 - x0) / w; for (let i = 0; i < 46; i++) { const t = from + (to - from) * R() ** (R() < .5 ? .5 : 1), a = Math.PI * (1 - t), full = to - from === 1, u = Math.cos(a) * (w / 2 + .18), top = y + (full ? w / 2 + .62 : Math.sin(a) * (w / 2 + .36)); hang(x0 + (x1 - x0) * (.5 + u / w) + nx * .27, top - R() * .12, z0 + (z1 - z0) * (.5 + u / w) + nz * .27, nx, nz, .15 + R() ** 2 * 1.15); } }
  for (const [i, n] of [[0, 9], [1, 16], [2, 10]]) for (let j = 0; j < n; j++) { const a = R() * 6.28; hang(cl[i][0] + Math.cos(a) * .30, tops[i] - .3 - R() * .2, cl[i][1] + Math.sin(a) * .30, Math.cos(a), Math.sin(a), .3 + R() * 1.2); }
  drape(5.4, 1.35, -1.0, 22, .8, .8, 1); drape(5.3, G(4, -6.2) + 4.1, -6.4, 24, .9, .9, 1);
  leaves(HIGH ? ivy : ivy.filter((_, i) => i % 2), leafMat('ivy', '#0d2407', '#3c5c12'));
  // árbol detrás del muro de la derecha: tronco retorcido y copa de racimos
  const treeAt = (tx, tz, s, seed) => { const RR = rng(seed), out = [], base = G(tx, tz) - .2, bark = std({ color: '#4a3a2a', roughness: .95 }); const limb = (p, d, len, r, lv) => { const pts = [p.clone()]; let q = p.clone(), e = d.clone(); const n = 5; for (let i = 0; i < n; i++) { e.add(V3((RR() - .5) * .42, .10, (RR() - .5) * .42)).normalize(); q = q.clone().addScaledVector(e, len / n); pts.push(q); } const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, r, 9), ps = g.attributes.position, c = new THREE.CatmullRomCurve3(pts); for (let i = 0; i < ps.count; i++) { const t = Math.floor(i / 10) / 14, m = c.getPoint(t), v = V3(ps.getX(i), ps.getY(i), ps.getZ(i)).sub(m).multiplyScalar(1 - .55 * t).add(m); ps.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); const me = new THREE.Mesh(g, bark); me.castShadow = me.receiveShadow = true; scene.add(me);
      if (lv === 0) { out.push([q, len * .62]); return; } const k = lv === 2 ? 5 : 4; for (let i = 0; i < k; i++) { const t = .55 + .45 * (i / (k - 1)), m = c.getPoint(t), a = i * 2.4 + RR(); limb(m, e.clone().multiplyScalar(.55).add(V3(Math.cos(a), .30 + RR() * .3, Math.sin(a))).normalize(), len * (.55 + RR() * .2), r * .46, lv - 1); } if (lv < 2) out.push([q, len * .5]); };
    limb(V3(tx, base, tz), V3(-.10, 1, .05), 2.3 * s, .20 * s, 2); const L = []; const per = HIGH ? 420 : 130; for (const [c, r] of out) for (let i = 0; i < per; i++) { const n = V3(RR() - .5, RR() - .42, RR() - .5).normalize(), rad = r * (.55 + .5 * RR() ** .5); L.push([c.clone().addScaledVector(n, rad).add(V3(0, -.1 * r, 0)), n.clone().add(V3(0, .25, 0)).normalize(), (.070 + RR() * .065) * (HIGH ? 1 : 1.5)]); } return L; };
  leaves([...treeAt(6.9, -3.9, 1.25, 77), ...treeAt(-8.6, -7.2, 1.3, 191)], leafMat('tree', '#16330a', '#5d7d1a'));

  /* ---------------------------------------------------------------- flores entre la hierba */
  const fN = HIGH ? 900 : 380, fp = new Float32Array(fN * 3), fs = new Float32Array(fN * 4); k = 0; tr = 0; while (k < fN && tr++ < 40000) { const x = rr(9) + .3, z = 5 - R() * 12, is = ter.at(x, z, 1); if (is < .42 || nzone(x, z) < .1) continue; if (Math.hypot(x - 1, z) < 1.5) continue; fp.set([x, G(x, z) + .13 + R() * .17, z], k * 3); fs.set([R(), R(), R(), R()], k * 4); k++; } function nzone(x, z) { return Math.sin(x * 1.7 + 1) * Math.cos(z * 1.3) + .5; }
  const pts = (geo, vert, frag, n) => { const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...shared, uPx: { value: 1 } }, vertexShader: `attribute vec4 s; varying vec4 vS; varying float vA; uniform float uOpen, uPx; ${WIND} void main(){ vec3 p = position; float z = 1., a = 1.; ${vert} vS = s; vA = a; vec4 q = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * q; gl_PointSize = z * uPx / -q.z; }`, fragmentShader: `varying vec4 vS; varying float vA; uniform float uTime, uOpen; void main(){ vec2 c = gl_PointCoord - .5; ${frag} }` }); const o = new THREE.Points(geo, m); o.frustumCulled = false; if (n) o.layers.set(1); return o; };
  const geo4 = (p, s, n) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.slice(0, n * 3), 3)); g.setAttribute('s', new THREE.BufferAttribute(s.slice(0, n * 4), 4)); return g; };
  const flowers = pts(geo4(fp, fs, k), 'vec2 w = wind(p); p.xz += w * .12; z = .036 + .030 * s.x;', `float r = length(c) * 2., a = atan(c.y, c.x) + vS.y * 6.; float pt = .62 + .34 * abs(cos(a * 2.5)); if (r > pt) discard; vec3 k = vS.z < .45 ? vec3(.92, .90, .84) : vS.z < .72 ? vec3(.95, .74, .16) : vS.z < .9 ? vec3(.78, .36, .62) : vec3(.40, .42, .92); k *= .62 + .6 * r; k = mix(vec3(.95, .62, .08), k, smoothstep(.20, .28, r)); gl_FragColor = vec4(k * 1.25, 1.);`); flowers.material.transparent = false; flowers.material.depthWrite = true; scene.add(flowers);

  /* ---------------------------------------------------------------- agua clara: se ve el fondo y refleja el cielo */
  const water = makeWater({ ...REG, uniforms: shared, transparent: true, distort: .040, pars: `${NOISE} ${TER} uniform float uOpen, uTime;`, body: `
      float dep = max(-ter(p).r, 0.); if (ter(p).r > .02) discard; float f = .045 + .955 * pow(1. - max(dot(N, V), 0.), 3.6);
      vec3 L = vec3(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}, ${SUN.z.toFixed(4)}); vec3 Nf = normalize(vec3(n.x * 2.4, 1., n.y * 2.4)); float sp = pow(max(dot(reflect(-V, Nf), L), 0.), 420.) * 26.;
      float path = dep / max(V.y, .12); float ab = 1. - exp(-path * 1.15); vec3 body = vec3(.018, .115, .115); float sh = smoothstep(.030, .0, dep) * .30;
      vec3 c = refl * f + vec3(1., .93, .8) * sp + body * ab * (1. - f) + vec3(.75, .85, .85) * sh * .35;
      float pg = exp(-d * .75) * uOpen * smoothstep(-.3, .5, q.y); c += vec3(.34, .22, .85) * pg * .35 + vec3(.5, .45, 1.) * abs(ring) * 1.6 * exp(-d * .3);
      float al = f + (1. - f) * ab; o = vec4(c, clamp(max(al, sh * .5), 0., 1.));` });
  water.mesh.material.blending = THREE.CustomBlending; water.mesh.material.blendSrc = THREE.OneFactor; water.mesh.material.blendDst = THREE.OneMinusSrcAlphaFactor; scene.add(water.mesh);

  /* ---------------------------------------------------------------- puerta */
  const teal = woodMaterial({ wood, noise, paint: '#1f7a68', bare: '#9a8e7c', peel: .41, gloss: .42, moss: .8, seed: 1.7 }), tealF = woodMaterial({ wood, noise, paint: '#186052', bare: '#93877a', peel: .43, gloss: .46, moss: 1, seed: 4.1 });
  const brass = new THREE.MeshStandardMaterial({ color: '#b79663', metalness: 1, roughness: .38 });
  const door = makeDoor({ woodMat: teal, frameMat: tealF, metal: brass }); door.group.position.copy(DOOR); door.group.rotation.y = -.20; scene.add(door.group);
  const portal = makePortal('night', { ...T, tGalaxy: { value: galaxy }, tNebula: { value: nebula } }); door.group.add(portal.mesh);

  /* ---------------------------------------------------------------- polen, y polvo de estrellas que sale de la puerta */
  const many = (n, f) => { const p = new Float32Array(n * 3), s = new Float32Array(n * 4); for (let i = 0; i < n; i++) { p.set(f(), i * 3); s.set([R(), R(), R(), R()], i * 4); } return geo4(p, s, n); };
  const glow = (o) => { o.material.blending = THREE.AdditiveBlending; return o; };
  const pollen = glow(pts(many(HIGH ? 150 : 70, () => [rr(8), .2 + R() * 2.6, 5 - R() * 12]), `p.x += mod(uTime * (.10 + s.x * .12) + s.y * 16., 16.) - 8.; p.y += sin(uTime * .5 + s.z * 30.) * .16; z = .014 + .016 * s.w; a = .35 + .65 * s.x;`, 'float r = length(c) * 2.; gl_FragColor = vec4(vec3(1., .92, .66) * smoothstep(1., .1, r) * vA * .55, 1.);', 1)); scene.add(pollen);
  const dust = glow(pts(many(HIGH ? 200 : 90, () => [rr(W * .42), .1 + R() * H * .9, 0]), `float l = fract(uTime * (.05 + s.x * .06) + s.y); p.z += l * (3.2 + s.z * 2.5); p.x += -l * 1.2 * s.w + sin(l * 7. + s.x * 20.) * .16 * l; p.y += sin(l * 5. + s.w * 9.) * .20 * l - l * l * .4 * s.z; a = uOpen * smoothstep(0., .08, l) * pow(1. - l, 1.4) * (.55 + .45 * sin(uTime * 5. + s.w * 60.)); z = .030 + .040 * s.z;`,
    'float r = length(c) * 2.; vec3 k = mix(vec3(.55, .65, 1.), vec3(1., .60, .95), vS.w); gl_FragColor = vec4(k * (exp(-r * r * 30.) * 6. + exp(-r * r * 5.) * .30) * smoothstep(1., .6, r) * vA, 1.);', 1)); door.group.add(dust);
  // unos vencejos muy arriba
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -.12, -.5, 0, .10, 0, 0, .10, 0, 0, -.12, 0, 0, .10, .5, 0, .10], 3));
  const birds = new THREE.InstancedMesh(bg, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: T, vertexShader: 'uniform float uTime; void main(){ vec3 p = position; float i = float(gl_InstanceID); p.y += abs(p.x) * sin(uTime * (7. + i * .6) + i * 2.) * .7; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.); }', fragmentShader: 'void main(){ gl_FragColor = vec4(.10, .14, .22, 1.); }' }), 7); birds.frustumCulled = false; scene.add(birds);

  /* ---------------------------------------------------------------- sol */
  const sun = new THREE.DirectionalLight('#ffe9c6', 4.6); sun.position.copy(SUN).multiplyScalar(26).add(V3(0, 0, -2)); sun.target.position.set(0, 0, -2); sun.castShadow = true;
  sun.shadow.mapSize.setScalar(HIGH ? 3072 : 1536); Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 9.5, bottom: -8, near: 4, far: 48 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .022; sun.shadow.radius = 2.2; scene.add(sun, sun.target);
  const spill = new THREE.PointLight('#7d62ff', 0, 5, 1.7); spill.position.set(-.1, 1.2, .8); door.group.add(spill);

  /* ---------------------------------------------------------------- imagen */
  const post = makePipeline(renderer, { ao: { radius: .42, amount: 1.25, tint: '#0a1420' }, bloom: .055, exposure: 1.06, contrast: 1.08, saturation: 1.16, vignette: .16, grain: .016, lift: [.0, .008, .022],
    fog: `vec3 applyFog(vec3 c, vec3 w, float d, bool sky){ if (sky) return c; float f = 1. - exp(-pow(d * .020, 1.6) * exp(-max(w.y, 0.) * .16)); return mix(c, vec3(.62, .78, .93), clamp(f, 0., .9)); }` });
  const st = stage(canvas, renderer, post, camera, { desktop: { fov: 36, shiftX: -.155, pos: [-1.35, 1.05, 6.7], aim: [.80, 1.62, 0] }, mobile: { fov: 47, shiftY: .13, pos: [-.35, 1.2, 7.3], aim: [.95, 1.5, 0] } });
  const size = () => { st.resize(); water.setSize(post.main.width, post.main.height); const px = post.main.height / (2 * Math.tan(camera.fov * Math.PI / 360)); for (const o of [flowers, pollen, dust]) o.material.uniforms.uPx.value = px; }; size();

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), look = new THREE.Vector2(), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; let was = null; const q1 = new THREE.Quaternion(); let lastO = -1, frameN = 0; renderer.shadowMap.autoUpdate = false;
  return {
    theme: 'light', resize: size, stats: () => ({ ...renderer.info.render, blades: gm.count, ivy: ivy.length }),
    pick(x, y) { ndc.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); ray.setFromCamera(ndc, camera); return ray.intersectObject(door.hit).length > 0; },
    update(o, t, l, kick, dt) {
      const oc = Math.min(1, Math.max(0, o)); if (was !== null && kick > was) shared.uKickT.value = t; was = kick;
      door.set(o); shared.uTime.value = T.uTime.value = t; shared.uOpen.value = oc; portal.u.uOpen.value = oc; portal.u.uKickT.value = shared.uKickT.value; portal.u.uGain.value = 1.1 + oc * .35;
      spill.intensity = oc * 7 * THREE.MathUtils.smoothstep(o, .35, .95); sun.intensity = 4.6 - oc * .9; post.film.uGrade.value.set(1 - oc * .05, 1 - oc * .06, 1 + oc * .03);
      for (let i = 0; i < 7; i++) { const a = t * .10 + i * .31, r = 9 + i * .8; M.compose(V3(-2 + Math.cos(a) * r * 1.5 + i * .5, 13 + Math.sin(a * 2 + i) * 1.0 + i * .4, -34 + Math.sin(a) * r), q1.setFromEuler(E.set(0, -a, .3)), V3(1, 1, 1)); birds.setMatrixAt(i, M); } birds.instanceMatrix.needsUpdate = true;
      const m = reduce ? 0 : 1, v = st.view; portal.u.uYaw.value = Math.atan2(DOOR.x - v.pos[0], v.pos[2]) + .01;
      renderer.shadowMap.needsUpdate = Math.abs(o - lastO) > 1e-4 || frameN++ % 3 === 0; lastO = o;   // las sombras del viento no necesitan ir a cada fotograma look.lerp(l, .045);
      camera.position.set(v.pos[0] + look.x * .75 * m + Math.sin(t * .09) * .07 * m, v.pos[1] - look.y * .30 * m + Math.sin(t * .13) * .025 * m, v.pos[2] - oc * .25); camera.lookAt(...v.aim); camera.updateMatrixWorld();
      post.shaft.box = screenBox(portal.mesh.parent, W, H, camera); post.shaft.k = oc * .10; post.film.uFlash.value = kick * .06;
      post.render(scene, camera, t); st.tick(dt);
    },
    dispose() { disposeScene(scene, post, env, renderer); ter.rt.dispose(); },
  };
}
