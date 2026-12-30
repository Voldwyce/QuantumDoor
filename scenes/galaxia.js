import * as THREE from 'three';
import { makeRenderer, makePipeline, stage, screenBox, disposeScene, loadTex, bakeTerrain, focusGrid, rng, HIGH } from './engine.js';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { NOISE, NIGHT, GAL_DIR, SUN, skyMesh, envFrom } from './worlds.js';
import { makeDoor, makePortal, woodMaterial, BEAM, BUMP, W, H, OPEN_ANGLE } from './door.js';
import { makeWater } from './water.js';

/* Skin «Galaxia»: un anfiteatro de pozas bioluminiscentes bajo una galaxia espiral.
   La puerta no lleva a ningún sitio de aquí: al otro lado es pleno verano, y el sol entra. */

const DOOR = new THREE.Vector3(1.0, 0.09, 0), REG = { x0: -32, z0: -48, size: 64 };

/* Pozas: celdas de Voronoi deformadas. Cada una tiene su nivel, su borde y su fondo.
   R altura, G nivel del agua, B distancia al borde, A azar de la celda */
const TERRAIN = /* glsl */`
  vec3 nl(vec2 p){ return textureLod(tNoise, p, 0.).rgb; }
  vec2 h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
  // ruido suave (sin octavas finas): deforma sin dejar dientes de sierra
  vec2 vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  vec3 ns(vec2 p, float l){ p *= 5.; vec2 a = vn(p) * .66 + vn(p * 2.1 + 7.) * .34 * step(l, 2.5) + .17 * step(2.5, l); return vec3(a, a.x); }
  float lev(vec2 id){ vec2 c = (id + .5) * 3.1; float e = length((c - vec2(.4, 2.2)) / vec2(7.4, 9.4)); return clamp(floor(max(0., (e - 1.) * 1.9 + (h2(id + 3.7).x - .5) * 1.5)), 0., 5.); }
  vec4 terrain(vec2 p){
    const float S = 3.1, ST = .36;
    vec2 q = (p + (ns(p * .031, 3.).rg - .5) * 4.6 + (ns(p * .11 + .3, 3.6).rg - .5) * 1.5) / S;
    vec2 n = floor(q), f = fract(q), mg, mr, ng = vec2(0); float md = 8.;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(i, j), r = g + .15 + h2(n + g) * .7 - f; float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; } }
    md = 8.; for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 g = mg + vec2(i, j), r = g + .15 + h2(n + g) * .7 - f; if (dot(mr - r, mr - r) > 1e-5) { float dd = dot(.5 * (mr + r), normalize(r - mr)); if (dd < md) { md = dd; ng = g; } } }
    vec2 id = n + mg, hs = h2(id + 3.7); float L = lev(id) * ST, Ln = lev(n + ng) * ST; md *= S;
    vec3 k = ns(p * .11, 2.), k2 = ns(p * .47, 1.);
    float far = length(p - vec2(.6, 3.4)), rw = (.17 + .20 * k.g) * (1. + far * .045), rim = (.055 + .11 * k.r) * smoothstep(rw, .0, md) + (k2.g - .5) * .035 * smoothstep(.5, 0., md);
    float dep = (.10 + .55 * hs.y) * smoothstep(rw * .55, 1.15, md) + .035 * smoothstep(rw * .5, rw, md);
    float h = L + rim - dep; if (Ln > L) h = mix(Ln + rim, h, smoothstep(.0, .40 + .2 * k.r + far * .055, md));   // el escalón cae hacia la poza de abajo
    // la poza de la puerta es una sola, grande y honda
    float b = length((p - vec2(.9, .9)) / vec2(4.0, 3.3)) + (k.r - .5) * .8; float m = smoothstep(1.02, .72, b);
    h = mix(h, -.16 - .42 * smoothstep(1., .25, b) + (k2.r - .5) * .06, m); L = mix(L, 0., step(.5, m)); md = mix(md, 2., m);
    return vec4(h, L, md, hs.x); }`;

const POOL = /* glsl */`
  float caustic(vec2 p){ float a = texture2D(tNoise, p * .23 + uTime * .013).b, b = texture2D(tNoise, p * .29 - uTime * .011 + .4).b; return pow(clamp(1. - abs(a - b) * 2.6, 0., 1.), 5.); }
  vec3 poolBody(vec2 p, float dep, float hue){
    vec3 cy = mix(vec3(.015, .60, .80), vec3(.36, .12, .98), smoothstep(.55, .95, hue));
    float g = exp(-dep * 8.5), g2 = exp(-dep * 2.6); float pulse = .82 + .18 * sin(uTime * .7 + hue * 20. + p.x * .4);
    return cy * (g * 1.5 * (.55 + 1.3 * caustic(p)) + g2 * .16) * pulse + vec3(.006, .012, .045); }`;

export async function mount(canvas) {
  const [noise, rock, wood, clouds, galaxy, nebula] = await Promise.all([loadTex('noise'), loadTex('rock'), loadTex('wood'), loadTex('clouds', { repeat: false, mip: false }), loadTex('galaxy', { repeat: false }), loadTex('nebula', { repeat: false })]);
  const renderer = makeRenderer(canvas, { shadows: false }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, 0.1, 90), R = rng(23);
  camera.layers.enable(1);
  const T = { uTime: { value: 0 }, tNoise: { value: noise } }, night = { ...T, tGalaxy: { value: galaxy }, tNebula: { value: nebula } };
  const ter = bakeTerrain(renderer, TERRAIN, { ...REG, res: HIGH ? 1536 : 1024, noise });
  const beamDir = new THREE.Vector3(-0.42, 0.50, -1).normalize();                                 // de dónde viene el sol del otro lado
  const shared = { ...night, tTer: { value: ter.tex }, uReg: { value: ter.reg }, tRock: { value: rock }, uDoor: { value: DOOR }, uKickT: { value: -99 }, uOpen: { value: 0 }, uDoorInv: { value: new THREE.Matrix4() }, uBeamDir: { value: beamDir }, uOpenA: { value: 0 } };

  scene.add(skyMesh('night', night));
  const env = envFrom(renderer, 'night', night, '#0a1c30'); scene.environment = env.texture; scene.environmentIntensity = 1.5;

  /* ---------------------------------------------------------------- roca */
  const COMMON = `${NOISE} ${NIGHT} ${BEAM} ${POOL} uniform sampler2D tTer; uniform vec3 uReg; uniform float uOpen;
    vec4 ter(vec2 p){ return texture2D(tTer, (p - uReg.xy) / uReg.z); }`;
  const rockMat = new THREE.ShaderMaterial({
    uniforms: shared, defines: { TX: (REG.size / ter.res).toFixed(5) },
    vertexShader: `uniform sampler2D tTer; uniform vec3 uReg; varying vec3 vW;
      void main(){ vec4 t = texture2D(tTer, (position.xz - uReg.xy) / uReg.z); float y = t.g > .01 ? max(t.r, t.g) : t.r; vW = vec3(position.x, y, position.z); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
    fragmentShader: `varying vec3 vW; uniform sampler2D tRock; uniform vec3 uDoor; ${COMMON}
      void main(){
        vec2 p = vW.xz; vec4 t = ter(p); float dist = length(cameraPosition - vW); vec3 V = (cameraPosition - vW) / dist;
        float beam = doorBeam(vW + vec3(0., .02, 0.));
        if (t.g > .01 && t.r < t.g) {                                                              // pozas altas: agua sin reflejo plano
          vec2 n = ((texture2D(tNoise, p * .16 + uTime * .006).rg - .5) * .9 + (texture2D(tNoise, p.yx * .43 - uTime * .009).gr - .5) * .6) * .07; vec3 N = normalize(vec3(n.x, 1., n.y)); vec3 r = reflect(-V, N); r.y = abs(r.y);
          float f = .05 + .62 * pow(1. - max(dot(N, V), 0.), 5.); vec3 c = mix(poolBody(p, t.g - t.r, t.a) * 1.25, nightSky(r, 0.), f); c += vec3(1., .74, .42) * beam * .7; gl_FragColor = vec4(c, 1.); return; }
        float e = TX * 1.2; vec3 N = normalize(vec3(ter(p - vec2(e, 0.)).r - ter(p + vec2(e, 0.)).r, 2. * e, ter(p - vec2(0., e)).r - ter(p + vec2(0., e)).r));
        float e4 = e * 3.; vec3 G = normalize(vec3(ter(p - vec2(e4, 0.)).r - ter(p + vec2(e4, 0.)).r, 2. * e4, ter(p - vec2(0., e4)).r - ter(p + vec2(0., e4)).r)); N = normalize(mix(N, G, .5));
        float st = smoothstep(.75, .35, N.y); vec3 a = texture2D(tRock, p * .42).rgb, b = texture2D(tRock, vec2(p.x + p.y, vW.y * 1.6) * .55).rgb, k = mix(a, b, st), k2 = texture2D(tRock, p * 1.9 + .3).rgb;
        vec2 d = (k.rg * 2. - 1.) * .95 + (k2.rg * 2. - 1.) * .45 / (1. + dist * .15); N = normalize(N + (st > .5 ? vec3(d.x, d.y, 0.) : vec3(d.x, 0., d.y)));
        float hgt = t.r - t.g, n1 = texture2D(tNoise, p * .09).r; vec3 alb = mix(vec3(.040, .034, .062), vec3(.125, .105, .165), k.b * .7 + n1 * .4) * mix(.75, 1.1, k2.b); float wet = smoothstep(.10, .0, hgt);
        alb *= mix(1., .55, wet); float ro = mix(.55, .16, wet) + k.b * .1;
        vec3 L = GD; float nl = max(dot(N, L), 0.); vec3 Hh = normalize(L + V); float sp = pow(max(dot(N, Hh), 0.), 2. / (ro * ro * ro + .003)) * (.35 / (ro + .12));
        vec3 c = alb * (mix(vec3(.10, .16, .30), vec3(.62, .36, .92), N.y * .5 + .5) * .85 + vec3(1.35, .85, 1.55) * nl * 1.6);
        float fr = pow(1. - max(dot(N, V), 0.), 5.); vec3 r = reflect(-V, N); r.y = abs(r.y); c += nightSky(r, 0.) * (.04 + .55 * fr) * (1. - ro) ; c += vec3(1., .72, 1.) * sp * .55 * smoothstep(0., .2, nl);
        // luz que sube del agua, y regueros que caen de una poza a la siguiente
        vec3 cy = mix(vec3(.02, .72, .95), vec3(.42, .16, 1.), smoothstep(.55, .95, t.a));
        c += cy * exp(-max(hgt, 0.) * 24.) * (.16 + .5 * (1. - N.y)) * (.6 + .8 * k.b);
        float strk = texture2D(tNoise, vec2(p.x * .42, vW.y * .05 + uTime * .03)).g; c += vec3(.04, .62, .85) * smoothstep(.55, 1., strk) * smoothstep(.93, .60, G.y) * smoothstep(.2, .8, abs(G.z) / (length(G.xz) + .01)) * (.14 + .16 * k.b);
        c += alb * vec3(1., .72, .40) * beam * (max(dot(N, uBeamDir), 0.) * 26. + 3.);
        c += alb * vec3(1., .70, .42) * uOpen * 1.6 * exp(-length(vW - uDoor - vec3(0., 1., 0.)) * .55) * smoothstep(-.6, .8, p.y);
        gl_FragColor = vec4(c, 1.); }`,
  });
  const ground = new THREE.Mesh(focusGrid(ter.reg, 0.6, 3.4, HIGH ? 480 : 260, 1.6), rockMat); ground.frustumCulled = false; scene.add(ground);

  /* ---------------------------------------------------------------- agua */
  const water = makeWater({ ...REG, uniforms: shared, pars: COMMON, distort: .05, body: `
      vec4 t = ter(p); if (t.g > .01) discard; float dep = max(-t.r, 0.);
      float f = .05 + .86 * pow(1. - max(dot(N, V), 0.), 3.8); float beam = doorBeam(vW);
      vec3 body = poolBody(p + n * 3., dep, t.a); body += vec3(.95, .60, .30) * beam * (1.3 * exp(-dep * 1.6) * (.5 + 1.2 * caustic(p * 1.7)));
      vec3 c = mix(body, refl, f); c += vec3(1., .80, .52) * beam * .10; c += vec3(.30, .85, 1.) * abs(ring) * 3.2 * exp(-d * .35);
      o = vec4(c, 1.);` });
  scene.add(water.mesh);

  /* ---------------------------------------------------------------- puerta sobre una losa */
  const teal = woodMaterial({ wood, noise, paint: '#17594f', bare: '#8b7d6c', peel: .44, gloss: .36, seed: 1.7 }), tealF = woodMaterial({ wood, noise, paint: '#12463f', bare: '#83766a', peel: .46, gloss: .40, seed: 4.1 });
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a878', metalness: 1, roughness: .30 });
  const door = makeDoor({ woodMat: teal, frameMat: tealF, metal: brass }); door.group.position.copy(DOOR); door.group.rotation.y = -.20; scene.add(door.group); door.group.updateMatrixWorld(true);
  shared.uDoorInv.value.copy(door.group.matrixWorld).invert();
  const portal = makePortal('summer', { ...T, tClouds: { value: clouds } }); door.group.add(portal.mesh);

  // piedras (losa y monolitos): esferas talladas por ruido
  const stoneMat = new THREE.ShaderMaterial({
    uniforms: shared, vertexShader: `varying vec3 vW, vN; void main(){ mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vW, vN; uniform sampler2D tRock; uniform vec3 uDoor; ${COMMON} ${BUMP}
      void main(){ float dist = length(cameraPosition - vW); vec3 V = (cameraPosition - vW) / dist, N = normalize(vN), A = abs(N); vec2 q = A.y > .6 ? vW.xz : A.x > A.z ? vW.zy : vW.xy; float s = dist > 14. ? .16 : .8;
        vec3 k = texture2D(tRock, q * s).rgb; N = bumpN(N, vW, q, k.rg * 2. - 1., 1.2); if (dot(N, V) < 0.) N = normalize(N + V * .2);
        vec3 alb = mix(vec3(.045, .038, .07), vec3(.13, .11, .17), k.b); float nl = max(dot(N, GD), 0.), fr = pow(1. - max(dot(N, V), 0.), 4.);
        vec3 c = alb * (mix(vec3(.08, .14, .28), vec3(.62, .36, .92), N.y * .5 + .5) * .8 + vec3(1.35, .85, 1.55) * nl * 2.); c += vec3(.75, .42, 1.) * fr * .20 * smoothstep(-.2, .5, dot(N, GD) + .3);
        c += vec3(.02, .60, .85) * exp(-max(vW.y, 0.) * (dist > 14. ? 1.3 : 9.)) * .22 * (.5 + k.b);
        c += alb * vec3(1., .72, .40) * doorBeam(vW + N * .01) * (max(dot(N, uBeamDir), 0.) * 26. + 3.); gl_FragColor = vec4(c, 1.); }`,
  });
  const carve = (seg, fn) => { const g = new THREE.IcosahedronGeometry(1, seg), p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); } g.deleteAttribute('normal'); g.deleteAttribute('uv'); const m = weld(g); m.computeVertexNormals(); return m; };
  const weld = (g) => { const p = g.attributes.position, map = new Map(), out = [], idx = []; for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`; if (!map.has(k)) { map.set(k, out.length / 3); out.push(p.getX(i), p.getY(i), p.getZ(i)); } idx.push(map.get(k)); } const n = new THREE.BufferGeometry(); n.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); n.setIndex(idx); return n; };
  const pn = new ImprovedNoise(), fb = (x, y, z, o = 4) => { let s = 0, a = 1; for (let i = 0; i < o; i++) { s += pn.noise(x, y, z) * a; x *= 2.03; y *= 2.03; z *= 2.03; a *= .5; } return s; };
  const inst = (geo, list, layer = 0) => { const im = new THREE.InstancedMesh(geo, stoneMat, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); list.forEach(([p, s, r], i) => im.setMatrixAt(i, m.compose(p, q.setFromEuler(e.set(...r)), s))); im.layers.set(layer); im.frustumCulled = false; scene.add(im); return im; };
  const slab = (() => { const g = new THREE.LatheGeometry([[.0001, 1], [.3, 1], [.6, .99], [.82, .95], [.93, .80], [.985, .45], [1, 0], [.97, -.6], [.9, -1]].map(([x, y]) => new THREE.Vector2(x, y)), 96), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z) || 1e-4, cx = x / r, cz = z / r, e = 1 + (fb(cx * 1.2 + 5, cz * 1.2, 2.2, 3) * .20 + fb(cx * 6, cz * 6, y * .8, 2) * .025) * r; p.setXYZ(i, x * e, y + fb(x * 2.2, 3, z * 2.2, 3) * .16 * (y > 0 ? 1 : 0), z * e); } g.computeVertexNormals(); return g; })();
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  inst(slab, [[V3(1.0, .0, .12), V3(1.22, .085, .66), [0, -.2, 0]], [V3(.42, -.14, 1.12), V3(.50, .15, .34), [0, .5, 0]], [V3(-.15, -.15, 1.95), V3(.42, .15, .30), [0, -.3, 0]], [V3(-.35, -.16, 2.85), V3(.46, .15, .33), [0, .9, 0]], [V3(-.95, -.165, 3.65), V3(.40, .15, .31), [0, .2, 0]]]);
  // agujas de roca al fondo: dan escala
  const spireGeo = (sd) => { const g = new THREE.CylinderGeometry(1, 1, 2, 64, 90, false), p = g.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const t = y * .5 + .5, r = Math.hypot(x, z) || 1e-4, cx = x / r, cz = z / r;
    let a = (1.12 - .62 * Math.pow(t, .8)) * Math.pow(Math.max(0, 1 - Math.pow(t, 7)), .5); a *= 1 + fb(cx * .9 + sd, y * 1.1, cz * .9, 3) * .75; const st = fb(sd, y * 7 + fb(cx, y * 2, cz + sd, 2) * .8, 1, 2); a *= 1 + st * .16 + Math.abs(fb(cx * 3 + sd, y * .8, cz * 3, 3)) * -.30 + fb(cx * 6, y * 9, cz * 6 + sd, 2) * .05;
    p.setXYZ(i, cx * r * a + fb(sd, y * .7, 4, 2) * .35, y + (t > .97 ? fb(x * 2, 1, z * 2) * .05 : 0), cz * r * a); } g.computeVertexNormals(); return g; };
  const sp = []; for (const [x, z, h, w] of [[-9.5, -29, 6.2, 2.9], [-6.6, -31, 3.0, 2.2], [-13.4, -33, 9.2, 4.0], [14.4, -30, 8.4, 3.4], [17.6, -27, 4.0, 2.6], [20.5, -31, 11, 4.4], [11.6, -36, 3.8, 2.6], [1.5, -44, 2.6, 3.4], [25, -29, 6.2, 3.2], [-18, -36, 6, 4], [4.8, -40, 3.4, 2.6]]) sp.push([V3(x, h * .36, z), V3(w * .42, h * .5, w * .38), [(R() - .5) * .16, R() * 6, (R() - .5) * .16]]);
  for (let i = 0; i < 4; i++) inst(spireGeo(i * 7.3 + 1.7), sp.filter((_, j) => j % 4 === i));

  /* ---------------------------------------------------------------- juncos de luz en las orillas */
  const N = HIGH ? 2600 : 1100, bl = new THREE.BufferGeometry(), seg = 6, bp = [], bi = [];
  for (let i = 0; i <= seg; i++) { const t = i / seg, w = i === seg ? .0 : .5 * (1 - t * .55); bp.push(-w, t, 0, w, t, 0); if (i < seg) { const a = i * 2; bi.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } }
  bl.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bl.setIndex(bi);
  const reedMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: shared,
    vertexShader: `attribute vec4 aS; varying float vT, vK; varying vec3 vW; uniform float uTime, uKickT; uniform vec3 uDoor; uniform sampler2D tNoise;
      void main(){ vec3 o = instanceMatrix[3].xyz; float t = position.y; vT = t; vK = aS.w; float a = aS.z * 6.283; vec3 view = normalize(vec3(cameraPosition.x - o.x, 0., cameraPosition.z - o.z)), side = vec3(view.z, 0., -view.x);
        float w = textureLod(tNoise, o.xz * .05 + uTime * .02, 0.).r - .5; vec2 q = o.xz - uDoor.xz; float d = length(q), age = uTime - uKickT; float g = exp(-abs(d - age * 5.) * 1.2) * exp(-age * .9) * step(0., age);
        vec2 lean = vec2(cos(a), sin(a)) * aS.y * .55 + vec2(w, w * .4) * .6 + q / max(d, .1) * g * .7; float b = t * t; vec3 p = o + side * position.x * aS.x + vec3(lean.x * b, t * (1. - .22 * b * dot(lean, lean)), lean.y * b) * aS.y; vW = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    fragmentShader: `varying float vT, vK; varying vec3 vW; ${NOISE} ${BEAM} uniform float uTime, uOpen;
      void main(){ vec3 tip = mix(vec3(.10, .95, 1.), vec3(.85, .30, 1.), step(.62, vK)); float pu = .6 + .4 * sin(uTime * (.6 + vK) + vK * 40.);
        vec3 c = mix(vec3(.012, .03, .06), vec3(.03, .10, .16), vT) + tip * (pow(vT, 7.) * 2.6 * pu + .02 * vT); c += vec3(.22, .24, .06) * doorBeam(vW) * 2.; gl_FragColor = vec4(c, 1.); }` });
  const reeds = new THREE.InstancedMesh(bl, reedMat, N), aS = new Float32Array(N * 4); { const m = new THREE.Matrix4(); let k = 0, tr = 0;
    while (k < N && tr++ < N * 60) { const near = R() < .6, x = near ? (R() - .5) * 17 : (R() - .5) * 44, z = near ? 6 - R() * 13 : 4 - R() * 34; const h = ter.at(x, z), L = ter.at(x, z, 1), e = h - L; if (e < -.07 || e > .10) continue; if (Math.hypot(x - DOOR.x, z - .5) < 1.7 || (z > 2.6 && Math.abs(x + 1) < 1.5)) continue;
      const cl = 1 + (R() * 5 | 0); for (let c = 0; c < cl && k < N; c++) { m.makeTranslation(x + (R() - .5) * .16, Math.max(h, L) - .05, z + (R() - .5) * .16); reeds.setMatrixAt(k, m); aS.set([.010 + R() * .010, .22 + R() ** 2 * .62, R(), R()], k * 4); k++; } }
    reeds.count = k; } bl.setAttribute('aS', new THREE.InstancedBufferAttribute(aS, 4)); reeds.frustumCulled = false; scene.add(reeds);

  /* ---------------------------------------------------------------- motas de luz, y pétalos que se cuelan del verano */
  const pts = (n, at, vert, frag, blending = THREE.AdditiveBlending) => { const p = new Float32Array(n * 3), s = new Float32Array(n * 4); for (let i = 0; i < n; i++) { p.set(at(), i * 3); s.set([R(), R(), R(), R()], i * 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('s', new THREE.BufferAttribute(s, 4));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending, uniforms: { ...shared, uPx: { value: 1 } }, vertexShader: `attribute vec4 s; varying vec4 vS; varying float vA; uniform float uTime, uOpen, uPx, uKickT; void main(){ vec3 p = position; float z = 1., a = 1.; ${vert} vS = s; vA = a; vec4 q = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * q; gl_PointSize = z * uPx / -q.z; }`, fragmentShader: `varying vec4 vS; varying float vA; uniform float uTime; void main(){ vec2 c = gl_PointCoord - .5; ${frag} }` });
    const o = new THREE.Points(g, m); o.frustumCulled = false; o.layers.set(1); return o; };
  const motes = pts(HIGH ? 260 : 120, () => [(R() - .5) * 26, .1 + R() ** 2 * 3.2, 5 - R() * 24], `p.x += sin(uTime * .21 + s.x * 40.) * .5; p.y += sin(uTime * .33 + s.y * 30.) * .22; p.z += cos(uTime * .17 + s.z * 30.) * .4; a = pow(.5 + .5 * sin(uTime * (.5 + s.w) + s.x * 60.), 2.); z = .030 + .035 * s.y;`,
    `float r = length(c) * 2.; vec3 k = mix(vec3(.25, .95, 1.), vec3(.9, .5, 1.), step(.7, vS.z)); gl_FragColor = vec4(k * (exp(-r * r * 26.) * 5. + exp(-r * r * 5.) * .35) * smoothstep(1., .6, r) * vA, 1.);`); scene.add(motes);
  const petals = pts(HIGH ? 90 : 45, () => [(R() - .5) * W * .8, .2 + R() * H * .85, 0], `float l = fract(uTime * (.045 + s.x * .05) + s.y); p.z += l * (4.5 + s.z * 3.); p.x += -l * 1.9 * (s.w - .2) + sin(l * 9. + s.x * 20.) * .22 * l; p.y += -l * l * 1.5 * s.z + sin(l * 7. + s.w * 9.) * .16 + l * .5; a = uOpen * smoothstep(0., .06, l) * smoothstep(1., .75, l) * step(.02, p.y); z = .020 + .018 * s.z;`,
    `float an = uTime * (1. + vS.x * 2.) + vS.y * 6.3; c = mat2(cos(an), sin(an), -sin(an), cos(an)) * c; c.y /= .30 + .55 * abs(sin(uTime * (1.3 + vS.z) + vS.w * 9.)); float r = length(c * vec2(1., 1.5 + c.x)); if (r > .42) discard; gl_FragColor = vec4(mix(vec3(1., .50, .60), vec3(1., .82, .52), vS.w) * .95, vA * smoothstep(.42, .36, r));`, THREE.NormalBlending); door.group.add(petals);

  /* ---------------------------------------------------------------- luces para la puerta (el resto calcula la suya) */
  const key = new THREE.DirectionalLight('#c9a2ff', 1.5); key.position.copy(GAL_DIR).multiplyScalar(20); scene.add(key);
  const front = new THREE.SpotLight('#b9c6ff', 34, 14, .34, .9, 1.7); front.position.set(-3.0, 3.1, 5.2); front.target.position.set(1, 1.2, 0); scene.add(front, front.target);
  const under = new THREE.PointLight('#1fd3ff', 2.4, 4, 1.8); under.position.set(.6, .08, 1.0); scene.add(under);
  const under2 = under.clone(); under2.position.set(2.3, .1, .4); scene.add(under2);
  const spill = new THREE.PointLight('#ffb765', 0, 5, 1.8); spill.position.set(-.15, 1.25, .75); door.group.add(spill);

  /* ---------------------------------------------------------------- imagen */
  const post = makePipeline(renderer, { ao: { radius: .5, amount: .9, tint: '#05030c' }, bloom: .10, exposure: 1.12, contrast: 1.07, saturation: 1.10, vignette: .30, lift: [.012, .004, .026],
    fog: `uniform sampler2D tNoise; uniform float uOpen; uniform vec3 uDoor;
      vec3 applyFog(vec3 c, vec3 w, float d, bool sky){ if (sky) return c; float hz = exp(-max(w.y, 0.) * .42); float n = texture2D(tNoise, w.xz * .018 + uTime * .0016).r; float f = 1. - exp(-pow(d * .024, 1.7) * (.55 + .9 * n) * hz);
        vec3 k = mix(vec3(.19, .07, .30), vec3(.05, .20, .40), smoothstep(1.6, .0, w.y)); return mix(c, k, clamp(f, 0., .93)); }`, fogUniforms: { tNoise: { value: noise }, uOpen: shared.uOpen, uDoor: shared.uDoor } });
  const st8 = stage(canvas, renderer, post, camera, {
    desktop: { fov: 35, shiftX: -.155, pos: [-1.55, 1.30, 6.7], aim: [.85, 1.56, 0] }, mobile: { fov: 46, shiftY: .13, pos: [-.35, 1.38, 7.3], aim: [.95, 1.44, 0] } });
  const size = () => { st8.resize(); water.setSize(post.main.width, post.main.height); const k = post.main.height / (2 * Math.tan(camera.fov * Math.PI / 360)); motes.material.uniforms.uPx.value = petals.material.uniforms.uPx.value = k; }; size();

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), look = new THREE.Vector2(), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; let was = null;
  return {
    theme: 'dark', resize: size, stats: () => ({ ...renderer.info.render }),
    pick(x, y) { ndc.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); ray.setFromCamera(ndc, camera); return ray.intersectObject(door.hit).length > 0; },
    update(o, t, l, kick, dt) {
      const oc = Math.min(1, Math.max(0, o)); if (was !== null && kick > was) shared.uKickT.value = t; was = kick;
      door.set(o); shared.uTime.value = T.uTime.value = t; shared.uOpen.value = oc; shared.uOpenA.value = o * OPEN_ANGLE; portal.u.uOpen.value = oc; portal.u.uKickT.value = shared.uKickT.value; portal.u.uGain.value = .60 + oc * .14;
      spill.intensity = oc * 9 * THREE.MathUtils.smoothstep(o, .35, .95); const m = reduce ? 0 : 1, v = st8.view; portal.u.uYaw.value = Math.atan2(DOOR.x - v.pos[0], v.pos[2]) - .18; look.lerp(l, .045);
      camera.position.set(v.pos[0] + look.x * .75 * m + Math.sin(t * .09) * .07 * m, v.pos[1] - look.y * .32 * m + Math.sin(t * .13) * .025 * m, v.pos[2] - oc * .25); camera.lookAt(...v.aim); camera.updateMatrixWorld();
      post.shaft.box = screenBox(portal.mesh.parent, W, H, camera); post.shaft.k = oc * .15; post.film.uFlash.value = kick * .10;
      post.render(scene, camera, t); st8.tick(dt);
    },
    dispose() { disposeScene(scene, post, env, renderer); ter.rt.dispose(); },
  };
}
