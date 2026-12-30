import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeRenderer, makePipeline, stage, screenBox, disposeScene, loadTex, rng, HIGH } from './engine.js';
import { NOISE, SUMMER } from './worlds.js';
import { makeDoor, woodMaterial, patch, BUMP, W, H } from './door.js';
import { makeWater } from './water.js';

/* Skin «Habitación»: la versión seria. Un recibidor a oscuras y, detrás, un cuarto con sol.
   La luz entra por la ventana del fondo, cruza la puerta y dibuja su sombra en el parqué. */

export async function mount(canvas) {
  const [noise, wood, stoneT, clouds] = await Promise.all([loadTex('noise'), loadTex('wood'), loadTex('stone'), loadTex('clouds', { repeat: false, mip: false })]);
  const renderer = makeRenderer(canvas, { shadows: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, .1, 60), R = rng(9); camera.layers.enable(1);
  scene.background = new THREE.Color('#050404');
  const T = { uTime: { value: 0 }, tNoise: { value: noise } }, shared = { ...T, tWood: { value: wood }, tStone: { value: stoneT }, uKickT: { value: -99 }, uDoor: { value: new THREE.Vector3(1, 0, 0) }, uOpen: { value: 0 } };
  const DX = 1.0, F = .115, WZ = -.02;                                      // la puerta está en el plano z = 0
  const add = (g, m, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; scene.add(o); return o; };
  const box = (w, h, d, x, y, z, r = 0) => { const g = r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return r ? g : g.toNonIndexed(); };
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 1, ...o });

  // pared pintada a brocha: mate, con aguas y la textura del rodillo
  const paint = (hex, ro = .62, bump = .5) => patch(std({ color: hex }), { key: 'wall', uniforms: { ...shared, uB: { value: bump }, uRo: { value: ro } }, vPars: 'varying vec3 vP, vNo;', vMain: 'vP = (modelMatrix * vec4(position, 1.)).xyz; vNo = normal;', fPars: `varying vec3 vP, vNo; uniform sampler2D tStone; uniform float uB, uRo; ${NOISE} ${BUMP} vec2 wU; vec3 wK;`,
    color: 'vec3 A = abs(vNo); wU = (A.y > .7 ? vP.xz : A.x > .7 ? vP.zy : vP.xy); wK = nz(wU * .23); diffuseColor.rgb *= .86 + .26 * wK.r; ', rough: 'roughnessFactor = uRo + .14 * (wK.g - .5);', normal: 'normal = bumpN(normal, -vViewPosition, wU, (texture2D(tStone, wU * 1.4).rg * 2. - 1.) * .16 * uB + (nz(wU * 5.) .rg - nz(wU * 5. + .01).rg) * .8 * uB, 1.);' });
  const upper = paint('#4a5a55', .74), lower = paint('#2f4540', .60, .3), warm = paint('#c9b392', .8), white = paint('#d8d0c0', .5, .2);

  // pared con el hueco de la puerta: tres paños, arrimadero con cuarterones, rodapié y guardasilla
  const o0 = DX - W / 2 - F, o1 = DX + W / 2 + F, oH = H + F, TOP = 4.2, L = -9, RR = 9;
  add(mergeGeometries([box(o0 - L, TOP, .2, (o0 + L) / 2, TOP / 2, -.1 + WZ), box(RR - o1, TOP, .2, (RR + o1) / 2, TOP / 2, -.1 + WZ), box(o1 - o0, TOP - oH, .2, DX, (TOP + oH) / 2, -.1 + WZ)]), upper);
  const wn = [], gapL = o0 - .08, gapR = o1 + .08, WH = 1.12; const run = (a, b) => { const w = b - a, c = (a + b) / 2; wn.push(box(w, WH, .018, c, WH / 2, .009 + WZ), box(w, .19, .034, c, .095, .017 + WZ, .006), box(w, .03, .044, c, .205, .02 + WZ, .010), box(w, .075, .030, c, WH - .02, .015 + WZ, .006), box(w, .030, .060, c, WH + .03, .03 + WZ, .010));
    const n = Math.max(1, Math.round(w / .72)), pw = w / n; for (let i = 0; i < n; i++) { const x = a + pw * (i + .5), hw = pw / 2 - .085, y0 = .33, y1 = WH - .15, m = .026; for (const [bw, bh, bx, by] of [[hw * 2, m, x, y0], [hw * 2, m, x, y1], [m, y1 - y0 + m, x - hw, (y0 + y1) / 2], [m, y1 - y0 + m, x + hw, (y0 + y1) / 2]]) wn.push(box(bw, bh, .024, bx, by, .026 + WZ, .009)); } };
  run(L, gapL); run(gapR, 5.2); add(mergeGeometries(wn.map((g) => (g.index ? g.toNonIndexed() : g))), lower);

  // parqué en espiga, barnizado: madera por pieza y un reflejo real encima
  const HERR = /* glsl */`
    // espiga: devuelve UV de la tabla, su azar y la distancia a la junta
    vec4 herr(vec2 p, out float e){ const float w = .115, l = .575; float k = l / w; vec2 q = p / w; float c = floor(q.x + 0.), r = floor(q.y); float s = mod(c - r, 2. * k); vec2 uv; float id;
      if (s < k) { uv = vec2(q.x - c + s, fract(q.y)); id = hash1(vec2(c - s, r)); } else { float s2 = mod(r - c - 1., 2. * k); uv = vec2(fract(q.y) + s2, fract(q.x)); id = hash1(vec2(c, r - s2) + 31.); }
      e = min(min(uv.x, k - uv.x), min(uv.y, 1. - uv.y)) * w; return vec4(uv.y * w * 1.7 + id * 7., uv.x * w * .55 + id * 3., id, s < k ? 1. : 0.); }`;
  const floorM = patch(std({ color: '#fff' }), { key: 'parquet', uniforms: shared, vPars: 'varying vec3 vP;', vMain: 'vP = (modelMatrix * vec4(position, 1.)).xyz;', fPars: `varying vec3 vP; uniform sampler2D tWood; ${NOISE} ${HERR} vec3 fK; float fE; vec4 fH; mat2 fR;`,
    color: `fR = mat2(.7071, .7071, -.7071, .7071); fH = herr(fR * vP.xz, fE); fK = texture2D(tWood, fH.xy).rgb; vec3 w = mix(vec3(.085, .040, .018), vec3(.34, .185, .085), fK.b * .75 + .25 * nz(vP.xz * .4).r) * (.66 + .62 * fH.z); diffuseColor.rgb = w * smoothstep(-.0006, .0022, fE);`,
    rough: 'roughnessFactor = .40 + .22 * (1. - fK.b) + .10 * nz(vP.xz * .8).g;', normal: 'normal = normalize((viewMatrix * vec4(normalize(vec3((fK.r * 2. - 1.) * .22 + (fH.z - .5) * .02, 1., (fK.g * 2. - 1.) * .10 + (fH.w - .5) * .012)), 0.)).xyz);' });
  const fl = add(new THREE.PlaneGeometry(18, 18), floorM, false); fl.rotation.x = -Math.PI / 2; fl.position.set(0, 0, 0);
  const gloss = makeWater({ x0: -9, z0: -9, size: 18, uniforms: shared, transparent: true, distort: 0, pars: `${NOISE} ${HERR} uniform float uTime; uniform sampler2D tWood;`, body: `float e; vec4 h = herr(mat2(.7071, .7071, -.7071, .7071) * p, e); vec3 k = texture2D(tWood, h.xy).rgb; vec4 g = vR; g.xy += (vec2(h.z - .5, h.w - .5) * .010 + (k.rg - .5) * .008) * g.w; vec3 s = vec3(0.); for (int i = 0; i < 6; i++) { float j = (float(i) - 2.5) * (.010 + .006 * k.b); s += min(texture2DProj(tDiffuse, g + vec4(j * .35, j, 0., 0.) * g.w).rgb, 2.2); } s /= 6.;
      float f = .035 + .60 * pow(1. - max(V.y, 0.), 3.6); o = vec4(s * f * (.55 + .45 * k.b) * smoothstep(-.001, .003, e), 1.);` });
  gloss.mesh.position.y = .0015; Object.assign(gloss.mesh.material, { blending: THREE.AdditiveBlending, depthWrite: false }); gloss.mesh.renderOrder = 2; gloss.mesh.layers.set(1); scene.add(gloss.mesh);

  // el cuarto de detrás: paredes claras, zócalo, ventana y el cielo de fuera
  const bz = -4.2, wx = -.75, wy = 1.62, ww = 1.5, wh = 1.9, xl = -2.2, xr = 3.4; const back = [box(wx - ww / 2 - xl, 3, .12, (xl + wx - ww / 2) / 2, 1.5, bz), box(xr - wx - ww / 2, 3, .12, (xr + wx + ww / 2) / 2, 1.5, bz), box(ww, wy - wh / 2, .12, wx, (wy - wh / 2) / 2, bz), box(ww, 3 - wy - wh / 2, .12, wx, (3 + wy + wh / 2) / 2, bz), box(.1, 3, 4.2, xl, 1.5, bz / 2 - .1), box(.1, 3, 4.2, xr, 1.5, bz / 2 - .1), box(xr - xl, .1, 4.2, (xl + xr) / 2, 3, bz / 2 - .1)];
  add(mergeGeometries(back), warm);
  const wf = [box(ww + .16, .07, .16, wx, wy + wh / 2, bz + .05, .01), box(ww + .24, .05, .24, wx, wy - wh / 2, bz + .09, .01), box(.07, wh, .16, wx - ww / 2, wy, bz + .05, .01), box(.07, wh, .16, wx + ww / 2, wy, bz + .05, .01), box(.05, wh, .05, wx, wy, bz, .008), box(ww, .035, .045, wx, wy + .28, bz, .008), box(ww, .035, .045, wx, wy - .35, bz, .008), box(xr - xl, .14, .03, (xl + xr) / 2, .07, bz + .08, .006)]; add(mergeGeometries(wf.map((g) => (g.index ? g.toNonIndexed() : g))), white);
  const out = new THREE.Mesh(new THREE.PlaneGeometry(ww + .1, wh + .1), new THREE.ShaderMaterial({ uniforms: { ...T, tClouds: { value: clouds } }, vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: `varying vec3 vW; ${NOISE} ${SUMMER} void main(){ vec3 d = normalize(vW - cameraPosition); d.y = d.y * 1.6 + .10; gl_FragColor = vec4(summerSky(normalize(d), 1.) * 2.4, 1.); }` })); out.position.set(wx, wy, bz - .08); scene.add(out);

  // sol de lado: otra ventana, fuera de plano, deja su sombra y la de una planta en la pared del fondo
  const leafG = (() => { const g = new THREE.PlaneGeometry(1, 1, 6, 10), q = g.attributes.position; for (let i = 0; i < q.count; i++) { const t = q.getY(i) + .5, u = q.getX(i) * 2, w = Math.pow(Math.sin(Math.PI * Math.min(1, t * .96 + .02)), .75) * .23; q.setXYZ(i, u * w, t, -.42 * t * t - Math.abs(u) * w * -.35); } g.computeVertexNormals(); return g; })();
  const PX = 2.86, PZ = -3.45, green = std({ color: '#2f5a2a', roughness: .42, side: THREE.DoubleSide }), stems = [], lv = []; { const RR = rng(31), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 15; i++) { const an = i * 2.4 + RR() * .5, r = .12 + RR() * .34, h = 1.0 + RR() * .92, c = new THREE.CatmullRomCurve3([[PX, .40, PZ], [PX + Math.cos(an) * r * .22, .40 + (h - .4) * .55, PZ + Math.sin(an) * r * .22], [PX + Math.cos(an) * r, h, PZ + Math.sin(an) * r]].map((v) => new THREE.Vector3(...v))); stems.push(new THREE.TubeGeometry(c, 14, .0065, 6).toNonIndexed());
      const d = new THREE.Vector3(Math.cos(an) * .8, .55 + RR() * .35, Math.sin(an) * .8).normalize(), q = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(d.x, d.z)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.acos(d.y))), g = leafG.clone(), k = .42 + RR() * .20; g.applyMatrix4(new THREE.Matrix4().compose(c.getPoint(1), q, new THREE.Vector3(k, k, -k))); lv.push(g.toNonIndexed()); } }
  add(mergeGeometries(stems), std({ color: '#4b5a2c', roughness: .6 })); add(mergeGeometries(lv), green);
  { const pot = new THREE.LatheGeometry([[0, 0], [.15, 0], [.165, .02], [.205, .36], [.222, .37], [.222, .42], [.198, .42], [.192, .37], [0, .37]].map(([x, y]) => new THREE.Vector2(x, y)), 48); pot.translate(PX, 0, PZ); add(pot, paint('#b86a48', .85, .8)); }
  const side = new THREE.SpotLight('#ffbd76', 10, 16, .34, .12, 0); side.position.set(-2.0, 2.75, -1.0); side.target.position.set(2.55, 1.35, bz); side.castShadow = true; side.shadow.mapSize.setScalar(HIGH ? 2048 : 1024); side.shadow.bias = -.0006; side.shadow.normalBias = .01; side.shadow.radius = 2.4; Object.assign(side.shadow.camera, { near: .3, far: 12 }); scene.add(side, side.target);
  { // el marco de esa ventana: solo proyecta sombra
    const m = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), g = [box(3, 1.2, .02, 0, 1.12, 0), box(3, 1.2, .02, 0, -1.12, 0), box(1.2, 1.2, .02, -.97, 0, 0), box(1.2, 1.2, .02, .97, 0, 0), box(.035, 1.1, .02, 0, 0, 0), box(.75, .035, .02, 0, .17, 0), box(.75, .035, .02, 0, -.19, 0)], o = add(mergeGeometries(g), m); o.receiveShadow = false; o.position.lerpVectors(side.position, side.target.position, .20); o.lookAt(side.position); }

  // puerta roja, casi entera, con su perchero de latón al lado
  const red = woodMaterial({ wood, noise, paint: '#7c2014', bare: '#9b7a58', peel: .20, gloss: .26, seed: 2.2 }), frameM = woodMaterial({ wood, noise, paint: '#324a45', bare: '#8f7a62', peel: .19, gloss: .34, seed: 6.3 });
  const brass = std({ color: '#c79a55', metalness: 1, roughness: .26 }), door = makeDoor({ woodMat: red, frameMat: frameM, metal: brass }); door.group.position.set(DX, 0, 0); scene.add(door.group);
  { const g = [], y = 1.62, x = 2.75; g.push(box(.92, .085, .022, x, y, .014, .008)); add(mergeGeometries(g.map((q) => (q.index ? q.toNonIndexed() : q))), red); const hk = []; for (let i = 0; i < 4; i++) { const u = x - .33 + i * .22; hk.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[u, y, .02], [u, y - .01, .07], [u, y - .06, .085], [u, y - .065, .115], [u, y - .03, .13]].map((v) => new THREE.Vector3(...v))), 20, .0075, 10)); const s = new THREE.SphereGeometry(.012, 14, 10); s.translate(u, y - .026, .131); hk.push(s); } add(mergeGeometries(hk.map((q) => q.toNonIndexed())), brass); }

  /* luces: el sol por la ventana, el rebote del cuarto y un hilo de luz fría en el recibidor */
  const sun = new THREE.SpotLight('#ffca86', 0, 30, .19, .3, 0); sun.position.set(-4.3, 3.80, -11.4); sun.target.position.set(1.9, 0, 1.2); sun.castShadow = true; sun.shadow.mapSize.setScalar(HIGH ? 2048 : 1024); Object.assign(sun.shadow.camera, { near: 4, far: 22 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .01; sun.shadow.radius = 3; sun.intensity = 17; scene.add(sun, sun.target);
  const room = new THREE.PointLight('#ffd9a8', 9, 9, 1.6); room.position.set(.3, 1.9, -2.2); scene.add(room);
  const spill = new THREE.SpotLight('#ffcf98', 0, 9, .95, 1, 1.5); spill.position.set(.95, 1.7, -1.5); spill.target.position.set(.7, .1, 3); spill.castShadow = true; spill.shadow.mapSize.setScalar(1024); spill.shadow.bias = -.0008; spill.shadow.normalBias = .02; spill.shadow.radius = 6; scene.add(spill, spill.target);
  const key = new THREE.SpotLight('#b4c6e4', 95, 18, .62, 1, 1.7); key.position.set(-2.8, 3.7, 5.2); key.target.position.set(1.1, 1.15, 0); scene.add(key, key.target); scene.add(new THREE.HemisphereLight('#7e90ac', '#4a3424', 1.05));
  { const s = new THREE.Scene(); s.background = new THREE.Color('#0d1014'); const lm = (c, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(5), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); }; lm('#ffc27a', 0, .4, -6, 2, 4); lm('#7e9bd0', -5, 3, 5, 3, 3); lm('#304050', 6, 1, 3, 2, 5); const p = new THREE.PMREMGenerator(renderer); scene.userData.env = p.fromScene(s, .03); scene.environment = scene.userData.env.texture; scene.environmentIntensity = .8; p.dispose(); }

  /* polvo en el haz */
  const n = HIGH ? 420 : 160, p = new Float32Array(n * 3), s4 = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const d = R() * 3.4, sx = .32, sy = -.36; p.set([DX - .2 + (R() - .5) * .95 + d * sx, .15 + R() * 1.95 + d * sy * .5, d - .2], i * 3); s4.set([R(), R(), R(), R()], i * 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('s', new THREE.BufferAttribute(s4, 4));
  const dust = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...shared, uPx: { value: 1 } }, vertexShader: 'attribute vec4 s; varying float vA; uniform float uTime, uOpen, uPx; void main(){ vec3 q = position; q.x += sin(uTime * .16 + s.x * 40.) * .14; q.y += sin(uTime * .21 + s.y * 40.) * .12; q.z += cos(uTime * .13 + s.z * 40.) * .12; vA = uOpen * (.25 + .75 * s.w * s.w) * step(.02, q.y); vec4 v = modelViewMatrix * vec4(q, 1.); gl_Position = projectionMatrix * v; gl_PointSize = (.007 + .010 * s.x) * uPx / -v.z; }', fragmentShader: 'varying float vA; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(1., .80, .52) * smoothstep(1., .1, r) * vA * .5, 1.); }' })); dust.frustumCulled = false; dust.layers.set(1); scene.add(dust);

  const post = makePipeline(renderer, { ao: { radius: .35, amount: 1.25, tint: '#060404' }, bloom: .07, exposure: 1.15, contrast: 1.05, saturation: 1.05, vignette: .34, grain: .026, lift: [.008, .008, .012] });
  const st = stage(canvas, renderer, post, camera, { desktop: { fov: 35, shiftX: -.155, pos: [-1.35, 1.32, 5.7], aim: [.85, 1.22, 0] }, mobile: { fov: 45, shiftY: .13, pos: [-.3, 1.35, 6.5], aim: [.98, 1.25, 0] } });
  const size = () => { st.resize(); gloss.setSize(post.main.width, post.main.height); dust.material.uniforms.uPx.value = post.main.height / (2 * Math.tan(camera.fov * Math.PI / 360)); }; size();
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), look = new THREE.Vector2(), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    theme: 'dark', resize: size, stats: () => ({ ...renderer.info.render }),
    pick(x, y) { ndc.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); ray.setFromCamera(ndc, camera); return ray.intersectObject(door.hit).length > 0; },
    update(o, t, l, kick, dt) {
      const oc = Math.min(1, Math.max(0, o)); door.set(o); shared.uTime.value = T.uTime.value = t; shared.uOpen.value = oc; spill.intensity = 5 + oc * 8;
      const m = reduce ? 0 : 1, v = st.view; look.lerp(l, .045); camera.position.set(v.pos[0] + look.x * .6 * m + Math.sin(t * .09) * .05 * m, v.pos[1] - look.y * .25 * m + Math.sin(t * .13) * .02 * m, v.pos[2] - oc * .22); camera.lookAt(...v.aim); camera.updateMatrixWorld();
      post.shaft.box = screenBox(door.group, W, H, camera); post.shaft.k = .05 + oc * .10; post.film.uFlash.value = kick * .05; post.render(scene, camera, t); st.tick(dt);
    },
    dispose() { disposeScene(scene, post, scene.userData.env, renderer); },
  };
}
