import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

/* Piezas comunes de las escenas: ruido GLSL, posproceso, agua con reflejo, puerta y partículas. */

export const GLSL_NOISE = /* glsl */`
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash31(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p3){ p3 = fract(p3 * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y); }
float vnoise3(vec3 p){ vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3. - 2. * f);
  float a = hash31(i), b = hash31(i + vec3(1,0,0)), c = hash31(i + vec3(0,1,0)), d = hash31(i + vec3(1,1,0));
  float e = hash31(i + vec3(0,0,1)), g = hash31(i + vec3(1,0,1)), h = hash31(i + vec3(0,1,1)), k = hash31(i + vec3(1,1,1));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z); }
float fbm(vec2 p){ float v = 0., a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 6; i++){ v += a * vnoise(p); p = m * p; a *= .5; } return v; }
float fbm3(vec3 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++){ v += a * vnoise3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= .5; } return v; }
// estrellas en direcciones: una por celda, con brillo, tamaño y titileo propios
vec3 starField(vec3 d, float scale, float density, float t){
  vec3 p = d * scale, c = floor(p), acc = vec3(0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec3 cell = c + vec3(x, y, z), h = hash33(cell);
    if (h.x > density) continue;
    vec3 sp = cell + .5 + (h - .5) * .7;
    float dist = length(p - sp);
    float tw = .65 + .35 * sin(t * (1.5 + h.y * 4.) + h.z * 40.);
    float mag = pow(h.y, 6.) * 3. + .15;
    vec3 col = mix(vec3(.75, .8, 1.), vec3(1., .82, .7), h.z);
    acc += col * mag * tw * smoothstep(.09 + h.z * .05, 0., dist);
  }
  return acc;
}
`;

export function makeRenderer(canvas, { exposure = 1, shadows = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  if (shadows) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
  return renderer;
}

/* bloom + salida + grano, viñeta y una pizca de aberración cromática */
export function makeComposer(renderer, scene, camera, { bloom = [0.6, 0.6, 0.7], grain = 0.04, vignette = 0.5, chroma = 0.0015, grade = [1, 1, 1] } = {}) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), ...bloom);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  const film = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
      uGrain: { value: grain }, uVig: { value: vignette }, uChroma: { value: chroma }, uGrade: { value: new THREE.Vector3(...grade) }, uFlash: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uGrain, uVig, uChroma, uFlash; uniform vec2 uRes; uniform vec3 uGrade; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
      void main(){ vec2 c = vUv - .5; float r2 = dot(c, c);
        vec2 off = c * r2 * uChroma * 40.;
        vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
        col *= uGrade;
        float vig = smoothstep(1.05, .2, length(c * vec2(uRes.x / uRes.y, 1.) * .85));
        col *= mix(1. - uVig, 1., vig);
        col += uFlash;
        col += (h(vUv * uRes) - .5) * uGrain;
        gl_FragColor = vec4(col, 1.); }`,
  });
  composer.addPass(film);
  return {
    composer, bloom: bloomPass, film,
    setSize(w, h) { composer.setSize(w, h); bloomPass.setSize(w, h); film.uniforms.uRes.value.set(w, h); },
    render(t) { film.uniforms.uTime.value = t % 100; composer.render(); },
  };
}

/* encuadre: la puerta a la derecha del texto en escritorio y arriba en móvil */
export function frame(camera, renderer, post, { desktopShift = -0.16, mobileShift = 0.12, fovDesk = 35, fovMob = 50 } = {}) {
  const w = innerWidth, h = innerHeight, portrait = w / h < 0.85;
  renderer.setSize(w, h, false); post.setSize(w, h);
  camera.aspect = w / h; camera.fov = portrait ? fovMob : fovDesk;
  if (portrait) camera.setViewOffset(w, h, 0, h * mobileShift, w, h);
  else camera.setViewOffset(w, h, w * desktopShift, 0, w, h);
  camera.updateProjectionMatrix();
  return portrait;
}

/* agua con reflejo real, ondas (también las que salen de la puerta al tocarla) y orilla luminosa */
export function makeWater({ size = 80, resolution = 1024, color = '#0b1a2e', deep = '#050a14', glow = '#4ff3ff', glowAmt = 1, heightTex = null, heightRange = [ -40, 40 ], ripple = 1, distort = 0.035, fresnel = [0.25, 1], tint = 0.55, extra = '' } = {}) {
  const geo = new THREE.PlaneGeometry(size, size);
  const shader = {
    uniforms: {
      color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
      uTime: { value: 0 }, uKick: { value: 0 }, uKickT: { value: -100 }, uOpen: { value: 0 },
      uColor: { value: new THREE.Color(color) }, uDeep: { value: new THREE.Color(deep) }, uGlow: { value: new THREE.Color(glow) },
      uGlowAmt: { value: glowAmt }, uHeight: { value: heightTex }, uRange: { value: new THREE.Vector4(...heightRange, size, 0) },
      uRipple: { value: ripple }, uDistort: { value: distort }, uFres: { value: new THREE.Vector2(...fresnel) }, uTint: { value: tint },
      uPortal: { value: new THREE.Color('#ffffff') }, uDoor: { value: new THREE.Vector3(0, 0, 0) },
    },
    vertexShader: /* glsl */`
      uniform mat4 textureMatrix; varying vec4 vUvR; varying vec3 vW;
      void main(){ vUvR = textureMatrix * vec4(position, 1.); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 color; uniform sampler2D tDiffuse; uniform sampler2D uHeight; varying vec4 vUvR; varying vec3 vW;
      uniform float uTime, uKick, uKickT, uOpen, uGlowAmt, uRipple, uDistort, uTint; uniform vec3 uColor, uDeep, uGlow, uPortal, uDoor; uniform vec4 uRange; uniform vec2 uFres;
      ${GLSL_NOISE}
      float terrainH(vec2 xz){ vec2 uv = xz / uRange.z + .5; return mix(uRange.x, uRange.y, texture2D(uHeight, uv).r); }
      void main(){
        vec2 p = vW.xz;
        // ondas finas
        float n1 = fbm(p * 1.3 + vec2(uTime * .05, uTime * .03)), n2 = fbm(p * 2.7 - vec2(uTime * .04, -uTime * .06));
        vec2 nrm = vec2(n1 - .5, n2 - .5) * .6 * uRipple;
        // anillos que salen de la base de la puerta
        float d = length(p - uDoor.xz);
        float rings = sin(d * 16. - uTime * 2.2) * exp(-d * .7) * .25;
        float age = uTime - uKickT, front = age * 1.6;
        rings += sin((d - front) * 22.) * exp(-abs(d - front) * 3.) * exp(-age * .55) * 1.4 * uKick;
        nrm += normalize(p - uDoor.xz + 1e-4) * rings * .35;
        vec4 uvr = vUvR; uvr.xy += nrm * uDistort * uvr.w;
        vec3 refl = texture2DProj(tDiffuse, uvr).rgb;
        vec3 V = normalize(cameraPosition - vW);
        float fres = mix(uFres.x, uFres.y, pow(1. - max(V.y, 0.), 3.));
        float depthMix = 1.;
        float shore = 0.;
        #ifdef HAS_HEIGHT
          float th = terrainH(p);
          shore = smoothstep(-.07, -.004, th);
          depthMix = smoothstep(-.02, -.45, th);
        #endif
        vec3 body = mix(uColor, uDeep, depthMix);
        vec3 col = mix(body, refl, fres * (1. - uTint * .5)) + body * uTint * .3;
        // borde que brilla donde el agua toca la roca, con un pulso lento
        float edge = pow(shore, 3.) * (.75 + .25 * sin(uTime * .8 + p.x * .7 + p.y * .5));
        col += uGlow * edge * uGlowAmt * .8;
        col += uGlow * pow(shore, 12.) * uGlowAmt * 1.2;
        // la luz de la puerta abierta sobre el agua
        float lp = exp(-d * .55) * (.6 + .4 * fbm(p * 3. + uTime * .2));
        col += uPortal * lp * uOpen * .35;
        ${extra}
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
  const water = new Reflector(geo, { textureWidth: resolution, textureHeight: resolution, clipBias: 0.003, color: 0xffffff, shader });
  if (heightTex) water.material.defines = { HAS_HEIGHT: 1 };
  water.rotation.x = -Math.PI / 2;
  const u = water.material.uniforms;
  return { mesh: water, u };
}

/* textura de madera hecha en un canvas: vetas, nudos y desgaste */
export function woodTexture({ base = '#4a3426', dark = '#2a1c14', light = '#6a4c38', w = 512, h = 1024, seed = 3, peel = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * w, wd = 1 + rnd() * 5;
    g.strokeStyle = rnd() < 0.5 ? dark : light; g.globalAlpha = 0.08 + rnd() * 0.18; g.lineWidth = wd;
    g.beginPath(); g.moveTo(x, 0);
    for (let y = 0; y <= h; y += 32) g.lineTo(x + Math.sin(y * 0.01 + i) * 6 + (rnd() - 0.5) * 3, y);
    g.stroke();
  }
  g.globalAlpha = 1;
  for (let i = 0; i < 6; i++) {
    const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 12;
    const gr = g.createRadialGradient(x, y, 0, x, y, r * 2); gr.addColorStop(0, dark); gr.addColorStop(1, 'transparent');
    g.fillStyle = gr; g.globalAlpha = 0.7; g.beginPath(); g.ellipse(x, y, r, r * 2.4, 0, 0, Math.PI * 2); g.fill();
  }
  if (peel) {
    // pintura desconchada: manchas de la madera de debajo
    g.globalAlpha = 1;
    for (let i = 0; i < peel.count; i++) {
      const x = rnd() * w, y = rnd() * h, r = 4 + rnd() * peel.size;
      g.fillStyle = peel.under; g.beginPath();
      for (let a = 0; a < 6.28; a += 0.6) { const rr = r * (0.5 + rnd() * 0.8); g.lineTo(x + Math.cos(a) * rr * 1.4, y + Math.sin(a) * rr); }
      g.closePath(); g.fill();
      g.strokeStyle = peel.edge; g.lineWidth = 1.5; g.stroke();
    }
    for (let i = 0; i < peel.moss; i++) {
      const x = rnd() * w, y = h - Math.pow(rnd(), 2) * h * 0.5, r = 6 + rnd() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, peel.mossColor); gr.addColorStop(1, 'transparent');
      g.fillStyle = gr; g.globalAlpha = 0.8; g.beginPath(); g.arc(x, y, r, 0, 6.28); g.fill();
    }
    g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/* puerta con marco: hoja con cuarterones, bisagras a un lado y manivela al otro.
   Devuelve el grupo, la bisagra (para girarla) y el tamaño del hueco para el portal. */
export function makeDoor({ W = 1.0, H = 2.2, frameW = 0.11, frameD = 0.16, leafT = 0.05, frameMat, leafMat, metal, hingeRight = true, windowHole = null, knob = 'lever' } = {}) {
  const group = new THREE.Group();
  const box = (w, h, d, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.castShadow = b.receiveShadow = true; return b; };
  // marco
  for (const sx of [-1, 1]) { const p = box(frameW, H + frameW, frameD, frameMat); p.position.set(sx * (W / 2 + frameW / 2), (H + frameW) / 2, 0); group.add(p); }
  const top = box(W + frameW * 2 + 0.04, frameW * 1.1, frameD + 0.03, frameMat); top.position.set(0, H + frameW * 0.55, 0); group.add(top);
  const cap = box(W + frameW * 2 + 0.1, frameW * 0.35, frameD + 0.07, frameMat); cap.position.set(0, H + frameW * 1.25, 0); group.add(cap);
  // hoja
  const side = hingeRight ? 1 : -1;
  const hinge = new THREE.Group(); hinge.position.set(side * W / 2, 0, 0); group.add(hinge);
  const leaf = new THREE.Group(); leaf.position.x = -side * W / 2; hinge.add(leaf);
  const LW = W - 0.01, LH = H - 0.01;
  let slab;
  if (windowHole) {
    // hoja con un hueco (la ventanita rota) hecha con Shape
    const s = new THREE.Shape(); s.moveTo(-LW / 2, 0); s.lineTo(LW / 2, 0); s.lineTo(LW / 2, LH); s.lineTo(-LW / 2, LH); s.closePath();
    const [hx, hy, hw, hh] = windowHole; const hole = new THREE.Path();
    hole.moveTo(hx - hw / 2, hy - hh / 2); hole.lineTo(hx + hw / 2, hy - hh / 2); hole.lineTo(hx + hw / 2, hy + hh / 2); hole.lineTo(hx - hw / 2, hy + hh / 2); hole.closePath();
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: leafT, bevelEnabled: false });
    g.translate(0, 0, -leafT / 2);
    // UV de las caras según x/y para que la textura cubra toda la hoja
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / LW + 0.5, pos.getY(i) / LH);
    slab = new THREE.Mesh(g, leafMat); slab.castShadow = slab.receiveShadow = true;
  } else {
    slab = box(LW, LH, leafT, leafMat); slab.position.y = LH / 2;
  }
  leaf.add(slab);
  const panel = (x, y, w, h) => {
    for (const sz of [1, -1]) {
      const m = 0.03;
      for (const [bw, bh, bx, by] of [[w, m, 0, h / 2 - m / 2], [w, m, 0, -h / 2 + m / 2], [m, h - 2 * m, -w / 2 + m / 2, 0], [m, h - 2 * m, w / 2 - m / 2, 0]]) {
        const b = box(bw, bh, 0.018, leafMat); b.position.set(x + bx, y + by, sz * (leafT / 2 + 0.009)); leaf.add(b);
      }
    }
  };
  if (!windowHole) { panel(0, LH * 0.72, LW * 0.68, LH * 0.36); panel(0, LH * 0.28, LW * 0.68, LH * 0.4); }
  else { panel(0, LH * 0.26, LW * 0.7, LH * 0.34); }
  // herrajes
  const hx = -side * (LW / 2 - 0.1);
  for (const sz of [1, -1]) {
    if (knob === 'lever') {
      const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.014, 32), metal); rose.rotation.x = Math.PI / 2;
      rose.position.set(hx, LH * 0.47, sz * (leafT / 2 + 0.007)); leaf.add(rose);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(hx, LH * 0.47, sz * (leafT / 2 + 0.01)), new THREE.Vector3(hx, LH * 0.47, sz * (leafT / 2 + 0.055)),
        new THREE.Vector3(hx + side * 0.04, LH * 0.47, sz * (leafT / 2 + 0.065)), new THREE.Vector3(hx + side * 0.13, LH * 0.465, sz * (leafT / 2 + 0.062)),
      ]);
      leaf.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.009, 12), metal));
    } else {
      const k = new THREE.Mesh(new THREE.SphereGeometry(0.035, 24, 16), metal); k.scale.z = 0.8;
      k.position.set(hx, LH * 0.47, sz * (leafT / 2 + 0.04)); leaf.add(k);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 12), metal); st.rotation.x = Math.PI / 2;
      st.position.set(hx, LH * 0.47, sz * (leafT / 2 + 0.02)); leaf.add(st);
    }
  }
  for (const y of [0.25, LH * 0.5, LH - 0.25]) {
    const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 12), metal); hg.position.set(side * (LW / 2 + 0.004), y, leafT / 2); leaf.add(hg);
  }
  return { group, hinge, leaf, slab, W, H, side };
}

/* partículas aditivas genéricas (chispas, polen, luciérnagas) con un vertex shader a medida */
export function makeSparks({ count = 300, spread = [10, 4, 10], center = [0, 1.5, 0], color = '#ffffff', size = 6, vertex, opacity = 1 }) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos.set([center[0] + (Math.random() - 0.5) * spread[0], center[1] + (Math.random() - 0.5) * spread[1], center[2] + (Math.random() - 0.5) * spread[2]], i * 3);
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uColor: { value: new THREE.Color(color) }, uSize: { value: size }, uOp: { value: opacity }, uPix: { value: Math.min(devicePixelRatio, 2) } },
    vertexShader: `attribute float seed; uniform float uTime, uOpen, uSize, uPix; varying float vA; varying float vS;
      void main(){ vec3 p = position; float a = 1.; ${vertex || ''}
        vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * uPix * (.5 + seed) * (4. / -mv.z); vA = a; vS = seed; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOp; varying float vA; varying float vS;
      void main(){ vec2 c = gl_PointCoord - .5; float d = length(c);
        float core = smoothstep(.5, 0., d); float cross = max(smoothstep(.06, 0., abs(c.x)) , smoothstep(.06, 0., abs(c.y))) * smoothstep(.5, .0, d);
        float a = (core * core + cross * step(.86, vS) * .8) * vA * uOp; if (a < .002) discard;
        gl_FragColor = vec4(uColor * (1. + step(.86, vS)), a); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false;
  return { points: pts, u: m.uniforms };
}

export function disposeAll(scene, ...extra) {
  scene.traverse((m) => {
    m.geometry?.dispose();
    [].concat(m.material || []).forEach((x) => { Object.values(x.uniforms || {}).forEach((u) => u?.value?.isTexture && u.value.dispose()); Object.values(x).forEach((v) => v?.isTexture && v.dispose()); x.dispose(); });
    m.getRenderTarget?.()?.dispose();
  });
  extra.forEach((e) => e?.dispose?.());
}
