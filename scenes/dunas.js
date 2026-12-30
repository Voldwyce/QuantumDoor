import * as THREE from 'three';
import { makeRenderer, makePipeline, stage, screenBox, disposeScene, loadTex, bakeTerrain, focusGrid, pass, blit, rng, HIGH } from './engine.js';
import { NOISE, DUSK, LOW_SUN, skyMesh, envFrom } from './worlds.js';
import { makeDoor, makePortal, woodMaterial, patch, BEAM, W, H, OPEN_ANGLE } from './door.js';

/* Skin «Dunas»: última luz en el desierto, una luna enorme y tus huellas hasta la puerta.
   Al otro lado está el fondo del mar. No cae ni una gota, pero los peces sí se atreven a salir. */

const DOOR = new THREE.Vector3(1.0, .02, 0), REG = { x0: -60, z0: -104, size: 120 };
const TERRAIN = /* glsl */`
  vec2 h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h2(i).x, h2(i + vec2(1, 0)).x, f.x), mix(h2(i + vec2(0, 1)).x, h2(i + vec2(1, 1)).x, f.x), f.y); }
  // perfil de duna: subida larga a barlovento, cresta viva y caída corta a sotavento
  float dune(float x){ x = fract(x); float a = x / .70, b = (1. - x) / .30; float k = .035; float h = max(.22 - abs(a - b), 0.) / .22; float m = max(min(a, b) - h * h * .055, 0.); return m * m * (1.55 - .55 * m); }
  float field(vec2 p, float wl, float s){ vec2 q = mat2(.95, .31, -.31, .95) * p; float w = (vn(q * .055 + s) - .5) * 1.5 + (vn(q * .15 + s * 2.) - .5) * .30; return dune(q.x / wl + w + s) * mix(.35, 1.15, vn(q * .045 + s * 3.)); }
  vec4 terrain(vec2 p){
    float d = length((p - vec2(.2, 2.6)) * vec2(.85, 1.)); float far = smoothstep(4.5, 26., d);
    float h = field(p, 21., .37) * (2.3 + 2.6 * smoothstep(20., 80., -p.y)) * far + field(p, 7.5, 1.9) * .42 * smoothstep(3., 12., d) + (vn(p * .35) - .5) * .16 * smoothstep(1., 5., d);
    h += smoothstep(30., 95., -p.y) * 2.4 - smoothstep(2., 18., p.y) * .4;
    vec2 q = p - vec2(1., 0.); q = mat2(.980, .1987, -.1987, .980) * q;                       // marco de la puerta
    // la arena se amontona contra las jambas y por detrás
    h += .30 * exp(-dot((q - vec2(-.95, -.10)) * vec2(1.5, 1.25), (q - vec2(-.95, -.10)) * vec2(1.5, 1.25))) + .42 * exp(-dot((q - vec2(.98, -.32)) * vec2(1.2, 1.3), (q - vec2(.98, -.32)) * vec2(1.2, 1.3)));
    float clear = smoothstep(1.30, .75, length(q - vec2(.0, .55))); h = mix(h, min(h, .0), clear);
    return vec4(h, 0., 0., 1.); }`;

export async function mount(canvas) {
  const [noise, wood] = await Promise.all([loadTex('noise'), loadTex('wood')]);
  const renderer = makeRenderer(canvas, { shadows: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, .1, 200), R = rng(77); camera.layers.enable(1);
  const T = { uTime: { value: 0 }, tNoise: { value: noise } }, ter = bakeTerrain(renderer, TERRAIN, { ...REG, res: HIGH ? 2048 : 1024, noise });
  // sombras largas de unas dunas sobre otras: el sol no se mueve, así que se calculan una vez
  const shRT = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, depthBuffer: false });
  { const m = pass(`uniform sampler2D tTer; uniform vec3 uReg; float hh(vec2 p){ return texture2D(tTer, (p - uReg.xy) / uReg.z).r; }
      void main(){ vec2 p = uReg.xy + vUv * uReg.z; vec3 L = vec3(${LOW_SUN.x.toFixed(4)}, ${LOW_SUN.y.toFixed(4)}, ${LOW_SUN.z.toFixed(4)}); vec3 o = vec3(p.x, hh(p) + .02, p.y); float s = 1., t = .12; for (int i = 0; i < 90; i++) { vec3 q = o + L * t; float d = q.y - hh(q.xz); s = min(s, .5 + 9. * d / t); t += max(.10, t * .045); if (t > 48.) break; }
        float a = 0.; for (int i = 0; i < 16; i++) { float f = float(i), an = f * 2.4, r = .4 + f * .35; a += max(hh(p + vec2(cos(an), sin(an)) * r) - o.y, 0.) / r; } gl_FragColor = vec4(smoothstep(0., 1., s), exp(-a / 16. * 3.2), 0., 1.); }`, { tTer: { value: ter.tex }, uReg: { value: ter.reg } }); blit(renderer, m, shRT); renderer.setRenderTarget(null); m.dispose(); }
  const beamDir = new THREE.Vector3(-.10, .62, -1).normalize();
  const shared = { ...T, tTer: { value: ter.tex }, uReg: { value: ter.reg }, tSh: { value: shRT.texture }, uDoor: { value: DOOR }, uOpen: { value: 0 }, uKickT: { value: -99 }, uDoorInv: { value: new THREE.Matrix4() }, uBeamDir: { value: beamDir }, uOpenA: { value: 0 } };
  scene.add(skyMesh('dusk', T)); const env = envFrom(renderer, 'dusk', T, '#a85c34'); scene.environment = env.texture; scene.environmentIntensity = .55;

  /* ---------------------------------------------------------------- arena: ondas del viento, huellas, destellos y polvo que corre */
  const sand = patch(new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1 }), { key: 'sand', uniforms: shared, vPars: 'uniform sampler2D tTer; uniform vec3 uReg; varying vec3 vP;', vMain: 'transformed.y = texture2D(tTer, (position.xz - uReg.xy) / uReg.z).r; vP = transformed;',
    fPars: /* glsl */`varying vec3 vP; uniform sampler2D tTer, tSh; uniform vec3 uReg, uDoor; uniform float uTime, uOpen; ${NOISE} ${BEAM}
      float th(vec2 p){ return texture2D(tTer, (p - uReg.xy) / uReg.z).r; } vec3 sN; float sF, sW; vec2 sSh;
      // huellas: pasos alternos sobre una curva que va de la cámara a la puerta
      vec2 path(float s){ return mix(vec2(-.75, 5.2), vec2(.86, 1.02), s) + vec2(sin(s * 3.1416) * .42, 0.); }
      float sole(vec2 q){ float w = mix(.040, .052, smoothstep(-.05, .10, q.y)); w *= 1. - .22 * exp(-pow((q.y + .015) * 24., 2.)); float d = length(vec2(q.x / w, max(abs(q.y) - .085, 0.) / w)) ; float in_ = smoothstep(1.08, .80, d); float rim = exp(-pow((d - 1.28) * 4.2, 2.)); float tread = .5 + .5 * sin(q.y * 190.); return -in_ * (.82 + .18 * tread) + rim * .34; }
      float steps(vec2 p){ float h = 0.; vec2 a = path(0.), b = path(1.); float s0 = clamp(dot(p - a, b - a) / dot(b - a, b - a), 0., 1.) * 10.; for (int i = -1; i <= 2; i++) { float k = floor(s0) + float(i); if (k < 0. || k > 10.) continue; vec2 c = path(k / 10.), dir = normalize(path(k / 10. + .02) - path(k / 10. - .02)); float sd = mod(k, 2.) * 2. - 1.; vec2 n = vec2(-dir.y, dir.x); c += n * sd * .105; vec2 r = p - c; float ta = sd * .12; vec2 q = vec2(dot(r, n), dot(r, dir)); q = mat2(cos(ta), -sin(ta), sin(ta), cos(ta)) * q; if (abs(q.x) < .13 && abs(q.y) < .24) h += sole(q); } return h * .030; }
      float micro(vec2 p, float ds){ float n = nz(p * .045).r, n2 = nz(p * .19).g; float ph = (p.x * .955 + p.y * .295) * 46. + (n - .5) * 46. + (n2 - .5) * 9.; float r = sin(ph); r = r * .5 + .5; r = r * r * (1.4 - .4 * r); float amp = .0062 * smoothstep(.30, .55, nz(p * .028 + .2).g) * ds; float f = steps(p); return r * amp * smoothstep(-.002, .004, f + .004) + f; }`,
    color: /* glsl */`vec2 p = vP.xz; float dist = length(cameraPosition - vP); float ds = 1. - smoothstep(6., 26., dist); sSh = texture2D(tSh, (p - uReg.xy) / uReg.z).rg; float x = ${(REG.size / 2048).toFixed(5)} * 1.4; vec3 g = normalize(vec3(th(p - vec2(x, 0.)) - th(p + vec2(x, 0.)), 2. * x, th(p - vec2(0., x)) - th(p + vec2(0., x))));
      float e = .0035 + dist * .0008; float m0 = micro(p, ds), mx = micro(p + vec2(e, 0.), ds), mz = micro(p + vec2(0., e), ds); sN = normalize(g + vec3(-(mx - m0) / e, 0., -(mz - m0) / e)); sF = steps(p);
      vec3 n1 = nz(p * .021), n2 = nz(p * .55); float gr = hash1(floor(p * 380.)); vec3 c = mix(vec3(.60, .285, .130), vec3(.80, .455, .235), n1.r * .7 + n2.r * .3); c = mix(c, vec3(.42, .175, .095), smoothstep(.55, .8, n1.g) * .45); c *= .90 + .16 * gr * ds; c *= 1. - .32 * smoothstep(0., -.018, sF);
      // polvo que corre a ras de suelo
      vec2 wd = vec2(p.x * .955 + p.y * .295, -p.x * .295 + p.y * .955); sW = smoothstep(.52, .86, nz(vec2(wd.x * .045 - uTime * .085, wd.y * .24)).r * .65 + nz(vec2(wd.x * .11 - uTime * .19, wd.y * .55)).g * .35); c = mix(c, vec3(.93, .60, .38), sW * .30); diffuseColor.rgb = c;`,
    normal: 'normal = normalize((viewMatrix * vec4(sN, 0.)).xyz);',
    emissive: /* glsl */`{ vec3 V = normalize(cameraPosition - vP), S = vec3(${LOW_SUN.x.toFixed(4)}, ${LOW_SUN.y.toFixed(4)}, ${LOW_SUN.z.toFixed(4)});
      // granos que hacen de espejo un instante
      vec2 gc = floor(vP.xz * 150.), h = hash2(gc); vec3 fn = normalize(vec3(h.x - .5, .75, h.y - .5) + sN * .6); float sp = pow(max(dot(reflect(-V, fn), S), 0.), 90.) * (1. - smoothstep(4., 15., length(cameraPosition - vP))); totalEmissiveRadiance += vec3(1., .74, .46) * sp * 2.2 * sSh.r;
      // luz del mar: haz con cáusticas por el hueco
      float b = doorBeam(vP + vec3(0., .01, 0.)); float a = abs(nz(vP.xz * .20 + uTime * .017).b - nz(vP.xz * .26 - uTime * .014 + .4).b); float ca = pow(clamp(1. - a * 2.7, 0., 1.), 4.); totalEmissiveRadiance += diffuseColor.rgb * vec3(.35, 1.75, 2.0) * b * (.55 + 3.6 * ca) * (.35 + .65 * max(dot(sN, uBeamDir), 0.));
      totalEmissiveRadiance += diffuseColor.rgb * vec3(.10, .85, 1.) * uOpen * .85 * exp(-length(vP - uDoor - vec3(-.1, .6, .5)) * .95); }` });
  const orig = sand.onBeforeCompile; sand.onBeforeCompile = (s) => { orig(s); s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse *= sSh.r; reflectedLight.indirectDiffuse *= sSh.g;'); };
  const gg = focusGrid(ter.reg, .3, 3.0, HIGH ? 560 : 260, 1.75); { const n = new Float32Array(gg.attributes.position.count * 3); for (let i = 1; i < n.length; i += 3) n[i] = 1; gg.setAttribute('normal', new THREE.BufferAttribute(n, 3)); }
  const ground = new THREE.Mesh(gg, sand); ground.receiveShadow = true; ground.frustumCulled = false; scene.add(ground);

  /* ---------------------------------------------------------------- puerta: azul comida por el sol */
  const blue = woodMaterial({ wood, noise, paint: '#2584a8', bare: '#b39a7d', peel: .43, gloss: .55, seed: 1.7 }), blueF = woodMaterial({ wood, noise, paint: '#1f6c8b', bare: '#a89076', peel: .46, gloss: .58, seed: 4.1 }), brass = new THREE.MeshStandardMaterial({ color: '#c49a5c', metalness: 1, roughness: .34 });
  const door = makeDoor({ woodMat: blue, frameMat: blueF, metal: brass }); door.group.position.copy(DOOR); door.group.rotation.y = -.20; scene.add(door.group); door.group.updateMatrixWorld(true); shared.uDoorInv.value.copy(door.group.matrixWorld).invert();
  const portal = makePortal('sea', T); door.group.add(portal.mesh);

  /* ---------------------------------------------------------------- peces que se atreven a salir */
  const fishGeo = (() => { const N = 22, M = 12, p = [], uv = [], ix = []; for (let i = 0; i <= N; i++) { const t = i / N, r = .34 * Math.pow(Math.sin(Math.PI * Math.min(1, t * .93 + .035)), .85) * (1 - .52 * t) + .012; for (let j = 0; j <= M; j++) { const a = j / M * Math.PI * 2; p.push(Math.cos(a) * r * .40, Math.sin(a) * r, .5 - t); uv.push(j / M, t); if (i < N && j < M) { const q = i * (M + 1) + j; ix.push(q, q + 1, q + M + 1, q + 1, q + M + 2, q + M + 1); } } }
    const tri = (...v) => { const b = p.length / 3; v.forEach((q) => { p.push(...q); uv.push(.5, 1.2); }); for (let k = 1; k < v.length - 1; k++) ix.push(b, b + k, b + k + 1); };
    tri([0, 0, -.44], [0, .24, -.80], [0, .17, -.70], [0, 0, -.62]); tri([0, 0, -.44], [0, 0, -.62], [0, -.17, -.70], [0, -.24, -.80]); tri([0, .20, .16], [0, .40, -.06], [0, .24, -.24], [0, .13, -.26]); tri([0, -.17, .02], [0, -.32, -.14], [0, -.12, -.20]); tri([.07, -.03, .18], [.24, -.13, .02], [.09, -.08, .06]); tri([-.07, -.03, .18], [-.09, -.08, .06], [-.24, -.13, .02]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return g; })();
  const FN = HIGH ? 26 : 14, fm = patch(new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: .30, metalness: .15, side: THREE.DoubleSide, iridescence: .7, iridescenceIOR: 1.5 }), { key: 'fish', uniforms: shared, vPars: 'attribute float aF; uniform float uTime; varying vec3 vQ; varying float vF; varying float vV;', vMain: 'vQ = position; vF = aF; vV = uv.y; { float t = .5 - position.z; transformed.x += sin(uTime * (9. + aF * 3.) - t * 5. + aF * 40.) * .10 * t * t; }',
    fPars: 'varying vec3 vQ; varying float vF; varying float vV; uniform float uOpen;', color: `{ vec3 a = mix(vec3(1., .40, .08), vec3(1., .66, .14), vF), be = vec3(1., .88, .70); vec3 c = mix(be, a, smoothstep(-.12, .05, vQ.y)); float bd = smoothstep(.030, .018, abs(vQ.z - .22)) + smoothstep(.034, .022, abs(vQ.z + .08)); c = mix(c, vec3(1., .97, .92), clamp(bd, 0., 1.) * step(vV, 1.1) * step(.5, vF)); c *= .86 + .14 * sin(vQ.z * 90.) * sin(vQ.y * 90.); if (vV > 1.1) c = a * .85; float ey = length(vec2(vQ.z - .33, vQ.y - .055)); if (vV < .3) { c = mix(c, vec3(.98), smoothstep(.040, .034, ey)); c = mix(c, vec3(.01), smoothstep(.026, .021, ey)); } diffuseColor.rgb = c; }`,
    emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.30, .42, .42) * uOpen;' });
  const fish = new THREE.InstancedMesh(fishGeo, fm, FN); { const a = new Float32Array(FN); for (let i = 0; i < FN; i++) a[i] = R(); fishGeo.setAttribute('aF', new THREE.InstancedBufferAttribute(a, 1)); } fish.castShadow = true; fish.frustumCulled = false; scene.add(fish);
  const fS = Array.from({ length: FN }, () => [R(), R(), R(), R()]);
  // ruta en ocho: nace dentro de la puerta, sale, da la vuelta sobre la arena y vuelve a entrar
  const route = (s, u, out) => { const a = u * Math.PI * 2, w = .55 + s[0] * .75, q = out; q.set(-.05 + Math.sin(a) * (1.05 * w + .3) - (1 - Math.cos(a)) * .95 * w, 1.10 + (s[1] - .5) * .85 + Math.sin(a * 2 + s[2] * 6) * .20 + (1 - Math.cos(a)) * .34, -.35 + (1 - Math.cos(a)) * (1.0 + s[3] * .55)); return q; };

  /* ---------------------------------------------------------------- burbujas, arena al viento */
  const pts = (n, at, vert, frag, blending) => { const p = new Float32Array(n * 3), s = new Float32Array(n * 4); for (let i = 0; i < n; i++) { p.set(at(), i * 3); s.set([R(), R(), R(), R()], i * 4); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('s', new THREE.BufferAttribute(s, 4));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending, uniforms: { ...shared, uPx: { value: 1 } }, vertexShader: `attribute vec4 s; varying vec4 vS; varying float vA; uniform float uTime, uOpen, uPx; void main(){ vec3 p = position; float z = 1., a = 1.; ${vert} vS = s; vA = a; vec4 q = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * q; gl_PointSize = z * uPx / -q.z; }`, fragmentShader: `varying vec4 vS; varying float vA; uniform float uTime; void main(){ vec2 c = gl_PointCoord - .5; ${frag} }` }); const o = new THREE.Points(g, m); o.frustumCulled = false; o.layers.set(1); return o; };
  const bub = pts(HIGH ? 90 : 45, () => [(R() - .5) * W * .85, .1 + R() * H * .8, 0], `float l = fract(uTime * (.05 + s.x * .05) + s.y); p.z += l * (1.6 + s.z * 2.4); p.x += -l * 1.1 * s.w + sin(uTime * 1.3 + s.x * 40.) * .05 * (1. + l * 2.); p.y += l * (1.1 + s.w * 1.4); a = uOpen * smoothstep(0., .05, l) * smoothstep(1., .92, l); z = (.030 + .085 * s.z * s.z) * (1. + smoothstep(.92, 1., l) * .5);`,
    `float r = length(c) * 2.; if (r > 1.) discard; float rim = smoothstep(.55, .97, r) * smoothstep(1., .95, r); float hl = smoothstep(.16, .04, length(c - vec2(-.17, -.19))) + .5 * smoothstep(.09, .02, length(c - vec2(.20, .20))); vec3 ir = .5 + .5 * cos(6.283 * (r * .9 + vS.x + vec3(0., .33, .67))); vec3 k = mix(vec3(.55, .95, 1.), ir, .45); gl_FragColor = vec4(k * rim * 1.2 + vec3(1., .95, .85) * hl * 1.7, (rim * .75 + hl + .05) * vA);`, THREE.NormalBlending); door.group.add(bub);
  const blow = pts(HIGH ? 900 : 350, () => [(R() - .5) * 26, R() ** 3 * .55, 6 - R() * 22], `float sp = 1.6 + s.x * 2.; p.x = mod(p.x + uTime * sp + 13., 26.) - 13.; p.z += uTime * 0. + sin(uTime * .7 + s.y * 20.) * .2; p.y += sin(uTime * 1.9 + s.z * 30.) * .05 + .03; float g = .5 + .5 * sin(uTime * .45 + p.x * .35 + s.w * 1.5); a = g * smoothstep(13., 9., abs(p.x)); z = .010 + .012 * s.w;`, `c.y *= 2.6; float r = length(c) * 2.; gl_FragColor = vec4(vec3(1., .66, .38) * smoothstep(1., .1, r) * vA * .32, 1.);`, THREE.AdditiveBlending); scene.add(blow);

  /* ---------------------------------------------------------------- luces e imagen */
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z), sun = new THREE.DirectionalLight('#ffa25a', 5.6); sun.position.copy(LOW_SUN).multiplyScalar(18).add(V3(1.6, 0, .6)); sun.target.position.set(1.6, 0, .6); sun.castShadow = true; sun.shadow.mapSize.setScalar(HIGH ? 2048 : 1024); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 7, bottom: -4, near: 2, far: 40 }); sun.shadow.bias = -.0005; sun.shadow.normalBias = .02; sun.shadow.radius = 2.5; scene.add(sun, sun.target);
  const front = new THREE.SpotLight('#cfe0ff', 26, 14, .34, 1, 1.7); front.position.set(-2.6, 2.4, 5.4); front.target.position.set(1, 1.2, 0); scene.add(front, front.target);
  const spill = new THREE.PointLight('#38d8ff', 0, 6, 1.7); spill.position.set(-.25, 1.25, 1.0); door.group.add(spill);
  const post = makePipeline(renderer, { ao: { radius: .4, amount: 1.0, tint: '#1c0a10' }, bloom: .075, exposure: .92, contrast: 1.06, saturation: 1.10, vignette: .24, grain: .020, lift: [.018, .004, .016],
    fog: `uniform sampler2D tNoise; vec3 applyFog(vec3 c, vec3 w, float d, bool sky){ if (sky) return c; float n = texture2D(tNoise, vec2(w.x * .010 - uTime * .004, w.z * .016)).r; float f = 1. - exp(-pow(d * .0135, 1.55) * (.55 + .9 * n) * exp(-max(w.y, 0.) * .10)); vec3 k = mix(vec3(1.10, .50, .26), vec3(.86, .40, .33), smoothstep(-20., 30., w.x)); return mix(c, k, clamp(f, 0., .95)); }`, fogUniforms: { tNoise: { value: noise } } });
  const st = stage(canvas, renderer, post, camera, { desktop: { fov: 35, shiftX: -.155, pos: [-1.45, 1.36, 6.7], aim: [.82, 1.48, 0] }, mobile: { fov: 46, shiftY: .13, pos: [-.35, 1.42, 7.3], aim: [.95, 1.42, 0] } });
  const size = () => { st.resize(); const k = post.main.height / (2 * Math.tan(camera.fov * Math.PI / 360)); bub.material.uniforms.uPx.value = blow.material.uniforms.uPx.value = k; }; size();

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), look = new THREE.Vector2(), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; let was = null, lastT = null, swim = 0;
  const M = new THREE.Matrix4(), P = V3(0, 0, 0), P2 = V3(0, 0, 0), Q = new THREE.Quaternion(), S = V3(1, 1, 1), L = new THREE.Matrix4(), UP = V3(0, 1, 0);
  return {
    theme: 'dark', resize: size, stats: () => ({ ...renderer.info.render }),
    pick(x, y) { ndc.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); ray.setFromCamera(ndc, camera); return ray.intersectObject(door.hit).length > 0; },
    update(o, t, l, kick, dt) {
      const oc = Math.min(1, Math.max(0, o)); if (was !== null && kick > was) shared.uKickT.value = t; was = kick;
      const d = lastT === null ? 9 : Math.min(9, Math.max(0, t - lastT)); lastT = t; swim = oc > .45 ? Math.min(1, swim + d / 4.5) : Math.max(0, swim - d / .9);
      door.set(o); shared.uTime.value = T.uTime.value = t; shared.uOpen.value = oc; shared.uOpenA.value = o * OPEN_ANGLE; portal.u.uOpen.value = oc; portal.u.uKickT.value = shared.uKickT.value; portal.u.uGain.value = .95 + oc * .25; spill.intensity = 7 * THREE.MathUtils.smoothstep(o, .35, .95);
      for (let i = 0; i < FN; i++) { const s = fS[i], u = (t * (.050 + s[2] * .022) + s[3] + i * .137) % 1, reach = THREE.MathUtils.smoothstep(swim * 1.35 - s[1] * .35, 0, 1); route(s, u, P); route(s, u + .012, P2); P.z = -.4 + (P.z + .4) * reach; P2.z = -.4 + (P2.z + .4) * reach; P.x *= .35 + .65 * reach; P2.x *= .35 + .65 * reach;
        const inside = THREE.MathUtils.smoothstep(P.z, -.02, .22), k = (.14 + s[0] * .13) * reach * inside; door.group.localToWorld(P); door.group.localToWorld(P2); Q.setFromRotationMatrix(L.lookAt(P2, P, UP)); fish.setMatrixAt(i, M.compose(P, Q, S.setScalar(Math.max(k, 1e-5)))); } fish.instanceMatrix.needsUpdate = true;
      const m = reduce ? 0 : 1, v = st.view; look.lerp(l, .045); camera.position.set(v.pos[0] + look.x * .75 * m + Math.sin(t * .09) * .07 * m, v.pos[1] - look.y * .30 * m + Math.sin(t * .13) * .025 * m, v.pos[2] - oc * .25); camera.lookAt(...v.aim); camera.updateMatrixWorld();
      post.shaft.box = screenBox(portal.mesh.parent, W, H, camera); post.shaft.k = oc * .16; post.film.uFlash.value = kick * .07; post.render(scene, camera, t); st.tick(dt);
    },
    dispose() { disposeScene(scene, post, env, renderer); ter.rt.dispose(); shRT.dispose(); },
  };
}
