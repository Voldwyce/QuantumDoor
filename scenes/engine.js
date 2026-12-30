import * as THREE from 'three';

/* Motor común: carga de texturas, terreno horneado en GPU y la cadena de posproceso.
   escena HDR (MSAA + profundidad) → oclusión ambiental → niebla con altura → bloom físico → rayos de luz → película */

/* ---------------------------------------------------------------- texturas */
const texCache = new Map();
export function loadTex(name, { repeat = true, mip = true } = {}) {
  if (!texCache.has(name)) {
    texCache.set(name, new THREE.TextureLoader().loadAsync(new URL(`../assets/${name}.webp`, import.meta.url).href).then((t) => {
      t.colorSpace = THREE.NoColorSpace;                     // datos, o color en espacio raíz que descodifica el sombreador
      t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mip;
      t.anisotropy = 8; t.userData.shared = true;
      return t;
    }));
  }
  return texCache.get(name);
}

/* ---------------------------------------------------------------- calidad */
export const params = new URLSearchParams(location.search);
export const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 560;
const saved = (() => { try { return sessionStorage.getItem('quantumdoor_q'); } catch (e) { return null; } })();
export let HIGH = params.get('q') ? params.get('q') !== 'low' : !coarse && saved !== 'low';
export function setLow() { HIGH = false; try { sessionStorage.setItem('quantumdoor_q', 'low'); } catch (e) { /* modo privado */ } }

export function makeRenderer(canvas, { shadows = false } = {}) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
  r.toneMapping = THREE.NoToneMapping;                       // el mapeo de tonos se hace al final, en la película
  r.outputColorSpace = THREE.LinearSRGBColorSpace;
  r.shadowMap.enabled = shadows; r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.info.autoReset = false;
  return r;
}

/* ---------------------------------------------------------------- pasada de pantalla completa */
const triGeo = new THREE.BufferGeometry();
triGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
triGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const fsMesh = new THREE.Mesh(triGeo); fsMesh.frustumCulled = false;
const fsScene = new THREE.Scene(); fsScene.add(fsMesh);
export function pass(fragmentShader, uniforms = {}, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `varying vec2 vUv;\n${fragmentShader}`, uniforms, depthTest: false, depthWrite: false, ...extra,
  });
}
export function blit(renderer, mat, target) {
  fsMesh.material = mat; renderer.setRenderTarget(target); renderer.render(fsScene, fsCam);
}

/* ---------------------------------------------------------------- terreno: una función GLSL horneada en una textura
   que usan el relieve, el agua y (leyéndola de vuelta) la colocación de objetos en JS */
export function bakeTerrain(renderer, glsl, { x0, z0, size, res = 1024, noise }) {
  const rt = new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const m = pass(`uniform sampler2D tNoise; uniform vec3 uReg; ${glsl}
    void main(){ gl_FragColor = terrain(uReg.xy + vUv * uReg.z); }`, { tNoise: { value: noise }, uReg: { value: new THREE.Vector3(x0, z0, size) } });
  blit(renderer, m, rt);
  const buf = new Uint16Array(res * res * 4);
  try { renderer.readRenderTargetPixels(rt, 0, 0, res, res, buf); } catch (e) { /* se queda a cero */ }
  renderer.setRenderTarget(null); m.dispose();
  const from = THREE.DataUtils.fromHalfFloat;
  const at = (x, z, ch = 0) => {
    const i = Math.min(res - 1, Math.max(0, ((x - x0) / size * res) | 0)), j = Math.min(res - 1, Math.max(0, ((z - z0) / size * res) | 0));
    return from(buf[(j * res + i) * 4 + ch]);
  };
  return { rt, tex: rt.texture, at, reg: new THREE.Vector3(x0, z0, size), res };
}

/* rejilla con más vértices cerca de un punto: detalle donde mira la cámara, pocos triángulos al fondo */
export function focusGrid(reg, cx, cz, seg, pow = 1.7) {
  const n = seg + 1, pos = new Float32Array(n * n * 3), idx = new Uint32Array(seg * seg * 6);
  const axis = (a, b, c) => { const out = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / seg * 2 - 1; out[i] = c + (t < 0 ? -(Math.abs(t) ** pow) * (c - a) : (t ** pow) * (b - c)); } return out; };
  const X = axis(reg.x, reg.x + reg.z, cx), Z = axis(reg.y, reg.y + reg.z, cz);
  let k = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { pos[k++] = X[i]; pos[k++] = 0; pos[k++] = Z[j]; }
  k = 0; for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.set([a, c, b, b, c, d], k); k += 6; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/* ---------------------------------------------------------------- cadena de imagen */
const DEPTH_FN = /* glsl */`
  uniform sampler2D tDepth; uniform mat4 uInvProj; uniform mat4 uCamW;
  vec3 viewPos(vec2 uv){ float d = textureLod(tDepth, uv, 0.).x; vec4 p = uInvProj * vec4(vec3(uv, d) * 2. - 1., 1.); return p.xyz / p.w; }`;

export function makePipeline(renderer, { fog = 'vec3 applyFog(vec3 c, vec3 w, float d, bool sky){ return c; }', fogUniforms = {}, ao = { radius: 0.45, amount: 1.1, tint: '#000000' },
  bloom = 0.07, exposure = 1, contrast = 1.05, saturation = 1.08, vignette = 0.28, grain = 0.022, chroma = 0.00016, lift = [0, 0, 0], shafts = 0 } = {}) {
  const rt = (o = {}) => new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
  const main = rt({ depthBuffer: true, samples: HIGH ? 4 : 2 });
  main.depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
  const lit = rt(), aoA = rt({ type: THREE.UnsignedByteType }), aoB = rt({ type: THREE.UnsignedByteType }), ray = rt(), rayB = rt();
  const LV = 6, down = [], up = []; for (let i = 0; i < LV; i++) { down.push(rt()); up.push(rt()); }
  const cam = { uInvProj: { value: new THREE.Matrix4() }, uCamW: { value: new THREE.Matrix4() } }, dep = { tDepth: { value: main.depthTexture } };
  const res = new THREE.Vector2(2, 2), uTime = { value: 0 };

  // oclusión ambiental a media resolución, con la normal reconstruida desde la profundidad
  const aoMat = pass(`${DEPTH_FN} uniform float uProjK, uRad; uniform vec2 uRes;
    void main(){
      float dz = texture2D(tDepth, vUv).x; if (dz >= .99999) { gl_FragColor = vec4(1); return; }
      vec3 p = viewPos(vUv); vec2 e = 1. / uRes;
      vec3 r = viewPos(vUv + vec2(e.x, 0)) - p, l = p - viewPos(vUv - vec2(e.x, 0)), u = viewPos(vUv + vec2(0, e.y)) - p, d = p - viewPos(vUv - vec2(0, e.y));
      vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
      float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853;
      float sr = min(uRad * uProjK / -p.z, .22), occ = 0.;
      for (int i = 0; i < 12; i++) { float f = (float(i) + .5) / 12., a = a0 + float(i) * 2.399963; vec2 o = vec2(cos(a), sin(a) * uRes.x / uRes.y) * sr * f;
        vec3 v = viewPos(vUv + o) - p; float q = dot(v, v); occ += max(dot(v, n) - .012 + p.z * .0012, 0.) / (q + .008) * step(q, uRad * uRad * 4.) * uRad; }
      gl_FragColor = vec4(vec3(clamp(1. - occ / 12. * 1.6, 0., 1.)), 1.); }`,
  { ...dep, ...cam, uProjK: { value: 1 }, uRad: { value: ao.radius }, uRes: { value: res } });
  const aoBlur = pass(`uniform sampler2D tMap, tDepth; uniform vec2 uDir; uniform float uNear, uFar;
    float lz(vec2 u){ float d = texture2D(tDepth, u).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
    void main(){ float z = lz(vUv), s = 0., w = 0.; for (int i = -3; i <= 3; i++){ vec2 u = vUv + uDir * float(i); float k = exp(-float(i * i) * .14) * exp(-abs(lz(u) - z) / z * 40.); s += texture2D(tMap, u).r * k; w += k; } gl_FragColor = vec4(vec3(s / w), 1.); }`,
  { tMap: { value: null }, ...dep, uDir: { value: new THREE.Vector2() }, uNear: { value: .1 }, uFar: { value: 100 } });
  const litMat = pass(`${DEPTH_FN} uniform sampler2D tMap, tAO; uniform float uAO; uniform vec3 uAOTint; uniform float uTime; ${fog}
    void main(){ vec3 c = max(texture2D(tMap, vUv).rgb, 0.); c = min(c, 60.); vec3 v = viewPos(vUv); bool sky = texture2D(tDepth, vUv).x >= .99999;
      if (!sky) { float a = pow(texture2D(tAO, vUv).r, uAO); a = mix(a, 1., smoothstep(1.2, 4., dot(c, vec3(.33)))); c *= mix(uAOTint, vec3(1), a); }
      vec3 w = (uCamW * vec4(v, 1.)).xyz; gl_FragColor = vec4(applyFog(c, w, length(v), sky), 1.); }`,
  { ...dep, ...cam, tMap: { value: main.texture }, tAO: { value: null }, uAO: { value: ao.amount }, uAOTint: { value: new THREE.Color(ao.tint) }, uTime, ...fogUniforms });
  // bloom por mipmaps (Jiménez 2014): suma energía repartida en vez de un umbral duro
  const downMat = pass(`uniform sampler2D tMap; uniform vec2 uPx; uniform float uFirst;
    vec3 s(float x, float y){ vec3 c = texture2D(tMap, vUv + vec2(x, y) * uPx).rgb; return uFirst > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .22) : c; }
    void main(){ vec3 c = s(0.,0.)*.125 + (s(-2.,2.)+s(2.,2.)+s(-2.,-2.)+s(2.,-2.))*.03125 + (s(0.,2.)+s(-2.,0.)+s(2.,0.)+s(0.,-2.))*.0625 + (s(-1.,1.)+s(1.,1.)+s(-1.,-1.)+s(1.,-1.))*.125; gl_FragColor = vec4(c, 1.); }`,
  { tMap: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  const upMat = pass(`uniform sampler2D tMap, tAdd; uniform vec2 uPx; uniform float uK;
    vec3 s(float x, float y){ return texture2D(tMap, vUv + vec2(x, y) * uPx).rgb; }
    void main(){ vec3 c = (s(-1.,1.)+s(1.,1.)+s(-1.,-1.)+s(1.,-1.)) + 2.*(s(0.,1.)+s(-1.,0.)+s(1.,0.)+s(0.,-1.)) + 4.*s(0.,0.); gl_FragColor = vec4(mix(texture2D(tAdd, vUv).rgb, c / 16., uK), 1.); }`,
  { tMap: { value: null }, tAdd: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: .62 } });
  // rayos de luz: desenfoque radial desde el hueco de la puerta
  const rayMat = pass(`uniform sampler2D tMap; uniform vec2 uC; uniform vec4 uBox; uniform float uLen, uFirst, uAsp;
    void main(){ vec2 d = (uC - vUv) * uLen / 14.; vec3 s = vec3(0); float w = 0.; float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))));
      for (int i = 0; i < 14; i++){ float f = (float(i) + j); vec2 u = vUv + d * f; vec3 c = textureLod(tMap, u, 0.).rgb; float k = 1. - f / 16.;
        if (uFirst > .5) { vec2 q = smoothstep(uBox.zw * 1.12, uBox.zw * .92, abs(u - uBox.xy)); c *= q.x * q.y; } s += c * k; w += k; }
      gl_FragColor = vec4(s / w, 1.); }`,
  { tMap: { value: null }, uC: { value: new THREE.Vector2(.5, .5) }, uBox: { value: new THREE.Vector4(.5, .5, .1, .1) }, uLen: { value: .6 }, uFirst: { value: 1 }, uAsp: { value: 1 } });
  const filmMat = pass(`uniform sampler2D tMap, tBloom, tRay; uniform float uTime, uBloom, uExp, uCon, uSat, uVig, uGrain, uChroma, uFlash, uRayK; uniform vec3 uLift, uGrade; uniform vec2 uRes;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec3 aces(vec3 v){ const mat3 A = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777), B = mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
      v = A * v; vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .4329510) + .238081; return clamp(B * (a / b), 0., 1.); }
    void main(){ vec2 c = vUv - .5; float r2 = dot(c, c); vec2 o = c * r2 * uChroma * 40.;
      vec3 col = vec3(texture2D(tMap, vUv + o).r, texture2D(tMap, vUv).g, texture2D(tMap, vUv - o).b);
      col = mix(col, texture2D(tBloom, vUv).rgb, uBloom); col += texture2D(tRay, vUv).rgb * uRayK;
      col *= uExp * uGrade * (1. + uFlash); col *= mix(1., smoothstep(1.0, .15, length(c * vec2(min(uRes.x / uRes.y, 1.6), 1.) * .92)), uVig);
      col = aces(col * 1.15); float l = dot(col, vec3(.2126, .7152, .0722)); col = max(mix(vec3(l), col, uSat), 0.);
      col = pow(col, vec3(1. / 2.2)); col = mix(vec3(.46), col, uCon) + uLift * (1. - l);
      float g = h(gl_FragCoord.xy + fract(uTime * 7.13) * 311.) + h(gl_FragCoord.xy + 57. + fract(uTime * 5.7) * 173.) - 1.;
      col += g * uGrain * (1. - .55 * l); gl_FragColor = vec4(clamp(col, 0., 1.), 1.); }`,
  { tMap: { value: lit.texture }, tBloom: { value: up[0].texture }, tRay: { value: rayB.texture }, uTime, uBloom: { value: bloom }, uExp: { value: exposure }, uCon: { value: contrast }, uSat: { value: saturation },
    uVig: { value: vignette }, uGrain: { value: grain }, uChroma: { value: chroma }, uFlash: { value: 0 }, uRayK: { value: 0 }, uLift: { value: new THREE.Vector3(...lift) }, uGrade: { value: new THREE.Vector3(1, 1, 1) }, uRes: { value: res } });

  let W = 2, H = 2, useAO = ao.amount > 0;
  const mats = [aoMat, aoBlur, litMat, downMat, upMat, rayMat, filmMat], rts = [main, lit, aoA, aoB, ray, rayB, ...down, ...up];
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
  return {
    film: filmMat.uniforms, lit: litMat.uniforms, main,
    shaft: { k: shafts, box: null },
    setSize(w, h) {
      W = Math.max(2, Math.round(w)); H = Math.max(2, Math.round(h)); res.set(W, H);
      main.setSize(W, H); lit.setSize(W, H); aoA.setSize(W >> 1, H >> 1); aoB.setSize(W >> 1, H >> 1); ray.setSize(W >> 2, H >> 2); rayB.setSize(W >> 2, H >> 2);
      for (let i = 0; i < LV; i++) { const a = Math.max(2, W >> (i + 1)), b = Math.max(2, H >> (i + 1)); down[i].setSize(a, b); up[i].setSize(a, b); }
    },
    setAO(v) { useAO = v; },
    render(scene, camera, t) {
      uTime.value = t; renderer.info.reset();
      renderer.setRenderTarget(main); renderer.clear(); renderer.render(scene, camera);
      cam.uInvProj.value.copy(camera.projectionMatrixInverse); cam.uCamW.value.copy(camera.matrixWorld);
      if (useAO) {
        aoMat.uniforms.uProjK.value = camera.projectionMatrix.elements[0] * .5; blit(renderer, aoMat, aoA);
        aoBlur.uniforms.uNear.value = camera.near; aoBlur.uniforms.uFar.value = camera.far;
        aoBlur.uniforms.tMap.value = aoA.texture; aoBlur.uniforms.uDir.value.set(2 / W, 0); blit(renderer, aoBlur, aoB);
        aoBlur.uniforms.tMap.value = aoB.texture; aoBlur.uniforms.uDir.value.set(0, 2 / H); blit(renderer, aoBlur, aoA);
        litMat.uniforms.tAO.value = aoA.texture;
      } else litMat.uniforms.tAO.value = white;
      blit(renderer, litMat, lit);
      let src = lit; for (let i = 0; i < LV; i++) { downMat.uniforms.tMap.value = src.texture; downMat.uniforms.uPx.value.set(1 / src.width, 1 / src.height); downMat.uniforms.uFirst.value = i ? 0 : 1; blit(renderer, downMat, down[i]); src = down[i]; }
      let a = down[LV - 1]; for (let i = LV - 2; i >= 0; i--) { upMat.uniforms.tMap.value = a.texture; upMat.uniforms.tAdd.value = down[i].texture; upMat.uniforms.uPx.value.set(1 / a.width, 1 / a.height); blit(renderer, upMat, up[i]); a = up[i]; }
      const s = this.shaft, on = s.box && s.k > .003;
      filmMat.uniforms.uRayK.value = on ? s.k : 0;
      if (on) {
        rayMat.uniforms.uBox.value.copy(s.box); rayMat.uniforms.uC.value.set(s.box.x, s.box.y + s.box.w * .25);
        rayMat.uniforms.tMap.value = down[0].texture; rayMat.uniforms.uFirst.value = 1; rayMat.uniforms.uLen.value = .75; blit(renderer, rayMat, ray);
        rayMat.uniforms.tMap.value = ray.texture; rayMat.uniforms.uFirst.value = 0; rayMat.uniforms.uLen.value = .22; blit(renderer, rayMat, rayB);
      }
      blit(renderer, filmMat, null);
    },
    dispose() { mats.forEach((m) => m.dispose()); rts.forEach((r) => r.dispose()); main.depthTexture.dispose(); white.dispose(); },
  };
}

/* rectángulo de la puerta en pantalla, para los rayos de luz */
const _v = new THREE.Vector3();
export function screenBox(obj, w, h, camera, out = new THREE.Vector4()) {
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
  for (const [x, y] of [[-w / 2, 0], [w / 2, 0], [-w / 2, h], [w / 2, h]]) { _v.set(x, y, 0).applyMatrix4(obj.matrixWorld).project(camera); x0 = Math.min(x0, _v.x); x1 = Math.max(x1, _v.x); y0 = Math.min(y0, _v.y); y1 = Math.max(y1, _v.y); }
  return out.set((x0 + x1) / 4 + .5, (y0 + y1) / 4 + .5, (x1 - x0) / 4, (y1 - y0) / 4);
}

/* ---------------------------------------------------------------- escena: tamaño, encuadre, calidad adaptativa y limpieza */
export function stage(canvas, renderer, post, camera, view) {
  let scale = 1, slow = 0, n = 0, acc = 0, portrait = false;
  const fixed = params.has('q');
  const apply = () => {
    const w = innerWidth, h = innerHeight; portrait = w / h < 0.85;
    const pr = Math.min(devicePixelRatio, coarse ? 1.75 : 2) * scale;
    renderer.setPixelRatio(1); renderer.setSize(Math.round(w * pr), Math.round(h * pr), false); post.setSize(w * pr, h * pr);
    camera.aspect = w / h; const v = portrait ? view.mobile : view.desktop;
    // en pantallas anchas se conserva el encuadre horizontal
    camera.fov = v.fov; camera.setViewOffset(w, h, w * (v.shiftX || 0), h * (v.shiftY || 0), w, h); camera.updateProjectionMatrix();
  };
  apply();
  return {
    resize: apply, get portrait() { return portrait; }, get view() { return portrait ? view.mobile : view.desktop; },
    // si la tarjeta gráfica no llega, baja la resolución antes de que se note el tirón
    tick(dt) {
      if (fixed || dt <= 0 || dt > .15 || document.hidden) return;   // por encima de 150 ms es el navegador ahorrando, no la GPU acc += dt; n += 1; if (n < 45) return;
      const ms = acc / n * 1000; acc = n = 0;
      if (ms > 21 && scale > .5) { slow += 1; scale = Math.max(.5, scale * (ms > 34 ? .72 : .85)); if (slow === 2) post.setAO(false); apply(); }
      else if (ms > 30 && HIGH) dispatchEvent(new Event('qd-slow'));      // ni así: se vuelve a montar con menos geometría
    },
  };
}

export function disposeScene(scene, ...extra) {
  const kill = (t) => t?.isTexture && !t.userData.shared && t.dispose();
  scene.traverse((m) => {
    m.geometry?.dispose();
    [].concat(m.material || [], m.customDepthMaterial || []).forEach((x) => { Object.values(x.uniforms || {}).forEach((u) => kill(u?.value)); Object.values(x).forEach(kill); x.dispose(); });
    m.getRenderTarget?.()?.dispose(); if (m.isInstancedMesh) m.dispose(); m.shadow?.dispose?.();
  });
  extra.forEach((e) => e?.dispose?.());
}

export function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
