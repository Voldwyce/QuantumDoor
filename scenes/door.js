import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE, SUMMER, NIGHT, SEA, DESERT } from './worlds.js';
import { rng } from './engine.js';

/* La puerta es la misma en los dos mundos: marco, hoja con ventanita de cuatro cristales, herrajes y el hueco que da al otro lado. */
export const W = 1.06, H = 2.24;
export const LITE = { x: 0, y: 1.70, w: 0.60, h: 0.66, bar: 0.034 };          // ventanita (centro, tamaño, grosor de la cruz)
export const OPEN_ANGLE = 1.86;

/* añade trozos GLSL a un material estándar de three sin perder luces, sombras ni entorno */
export function patch(mat, { uniforms = {}, vPars = '', vMain = '', fPars = '', color = '', rough = '', metal = '', normal = '', emissive = '', key = '' }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${vPars}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vMain}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${fPars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${metal}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emissive}`);
  };
  mat.customProgramCacheKey = () => key || (vMain + color + rough + normal + emissive);
  return mat;
}
/* normal a partir de una textura (RG = normal, B = altura) y unas UV cualesquiera */
export const BUMP = /* glsl */`
  vec3 bumpN(vec3 n, vec3 eye, vec2 uv, vec2 t, float k){
    vec3 q0 = dFdx(eye), q1 = dFdy(eye); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
    vec3 a = cross(q1, n), b = cross(n, q0); vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
    float m = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
    return normalize(T * m * t.x * k + B * m * t.y * k + n); }`;

/* tablas biseladas con UV a lo largo de la veta y la medida de cada pieza para gastar los cantos */
function plank(w, h, d, x, y, z, { r = 0.006, along = h >= w ? 'y' : 'x', R, seg = 2, rot = 0 }) {
  const g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w * .45, h * .45, d * .45)); g.deleteAttribute('uv');
  const p = g.attributes.position, n = g.attributes.normal, N = p.count, uv = new Float32Array(N * 2), aL = new Float32Array(N * 3), aH = new Float32Array(N * 3), ou = R() * 7, ov = R() * 7;
  for (let i = 0; i < N; i++) {
    const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), side = Math.abs(n.getX(i)) > .7 ? 0 : Math.abs(n.getY(i)) > .7 ? 1 : 2;
    const A = along === 'y' ? Y : X, B = side === 2 ? (along === 'y' ? X : Y) : Z + (along === 'y' ? X : Y);
    uv[i * 2] = B * 1.7 + ou; uv[i * 2 + 1] = A * .55 + ov; aL.set([X, Y, Z], i * 3); aH.set([w / 2, h / 2, d / 2], i * 3);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aL', new THREE.BufferAttribute(aL, 3)); g.setAttribute('aH', new THREE.BufferAttribute(aH, 3));
  if (rot) g.rotateZ(rot); g.translate(x, y, z); return g;
}

export function woodMaterial({ wood, noise, paint = '#1c5a50', bare = '#8a7a66', peel = 0.42, gloss = 0.42, moss = 0, seed = 0 }) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 });
  m.userData.u = { uPeel: { value: peel } };
  return patch(m, {
    key: 'wood', uniforms: { tWood: { value: wood }, tNoise: { value: noise }, uPaint: { value: new THREE.Color(paint) }, uBare: { value: new THREE.Color(bare) }, uPeel: m.userData.u.uPeel, uGloss: { value: gloss }, uMoss: { value: moss }, uSeed: { value: seed } },
    vPars: 'attribute vec3 aL, aH; varying vec3 vL, vHf, vO; varying vec2 vWu;', vMain: 'vL = aL; vHf = aH; vO = position; vWu = uv;',
    fPars: `uniform sampler2D tWood, tNoise; uniform vec3 uPaint, uBare; uniform float uPeel, uGloss, uMoss, uSeed; varying vec3 vL, vHf, vO; varying vec2 vWu; float gPaint, gH, gMoss; vec3 gW; ${BUMP}`,
    color: `
      gW = texture2D(tWood, vWu).rgb; gH = gW.b; vec2 np = vO.xy * .42 + vO.z * .3 + uSeed;
      vec3 e3 = vHf - abs(vL); float ed = max(min(e3.x, e3.y), min(max(e3.x, e3.y), e3.z));                     // distancia a la arista más cercana
      float n1 = texture2D(tNoise, np * vec2(1.1, .55)).r, n2 = texture2D(tNoise, np * vec2(4.6, 2.1)).g, n3 = texture2D(tNoise, np * vec2(11., 3.6) + .3).g;
      float wear = n1 * .55 + n2 * .28 + n3 * .17 + (1. - gH) * .16 + exp(-ed * 95.) * .20 + smoothstep(.55, .0, vO.y) * .13;
      float th = 1. - uPeel; gPaint = 1. - smoothstep(th - .010, th + .010, wear); float lip = smoothstep(th - .055, th - .008, wear) * gPaint;
      vec3 bare = uBare * mix(.62, 1.12, smoothstep(.1, .9, gH)) * mix(.8, 1.15, n1);
      vec3 pt = uPaint * mix(.72, 1.22, n2 * .6 + n1 * .4) * mix(.86, 1.05, gH); pt = mix(pt, pt * 1.45 + .035, lip * .8);
      diffuseColor.rgb = mix(bare, pt, gPaint) * mix(.55, 1., smoothstep(.0, .014, ed + .004));
      gMoss = uMoss * smoothstep(.50, .78, texture2D(tNoise, np * 2.3 + .6).r * .7 + texture2D(tNoise, np * 9.).g * .3 + smoothstep(.75, .0, vO.y) * .34); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.10, .19, .035) * (.6 + n3), gMoss);`,
    rough: 'roughnessFactor = mix(mix(.92, uGloss + .16 * n3 + .1 * (1. - gH), gPaint), .97, gMoss);',
    normal: `normal = bumpN(normal, -vViewPosition, vWu, (gW.rg * 2. - 1.) * mix(1., .34, gPaint), 1.15); { float h0 = gPaint * .0012; vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec3 r1 = cross(q1, normal), r2 = cross(normal, q0); float dt = dot(q0, r1); vec3 g = sign(dt) * (dFdx(h0) * r1 + dFdy(h0) * r2); normal = normalize(abs(dt) * normal - g); }`,
  });
}

export function makeDoor({ woodMat, frameMat, metal, glass = true, seed = 5 }) {
  const R = rng(seed), group = new THREE.Group(), F = 0.115, D = 0.17;
  // marco: jambas, dintel con cornisa y umbral
  const fr = [];
  for (const s of [-1, 1]) {
    fr.push(plank(F, H + .02, D, s * (W / 2 + F / 2), H / 2, 0, { R, r: .008 }));
    fr.push(plank(.028, H + .05, .02, s * (W / 2 + .03), H / 2, D / 2 + .008, { R, r: .006 }), plank(.022, H + .10, .026, s * (W / 2 + F - .008), H / 2 + .02, D / 2 + .010, { R, r: .008 }));
    fr.push(plank(F + .035, .17, D + .045, s * (W / 2 + F / 2), .085, 0, { R, r: .009 }));                       // zócalo de la jamba
  }
  fr.push(plank(W + F * 2, F, D, 0, H + F / 2, 0, { R, r: .008 }), plank(W + F * 2 - .05, .02, .02, 0, H + .03, D / 2 + .008, { R, r: .006 }));
  fr.push(plank(W + F * 2 + .06, .045, D + .05, 0, H + F + .022, 0, { R, r: .010 }), plank(W + F * 2 + .15, .036, D + .13, 0, H + F + .062, 0, { R, r: .012 }), plank(W + F * 2 + .08, .022, D + .07, 0, H + F + .091, 0, { R, r: .008 }));
  const frame = new THREE.Mesh(mergeGeometries(fr), frameMat); group.add(frame);

  // hoja: largueros, travesaños, dos cuarterones en relieve y la cruz de la ventanita
  const T = .044, gap = .005, LW = W - gap * 2, LH = H - gap * 2, y0 = gap, st = (LW - LITE.w) / 2, lf = [];
  const x1 = LITE.w / 2 + st / 2, winB = LITE.y - LITE.h / 2, winT = LITE.y + LITE.h / 2;
  for (const s of [-1, 1]) lf.push(plank(st, LH, T, s * x1, y0 + LH / 2, 0, { R, r: .005 }));
  const rail = (a, b) => lf.push(plank(LITE.w, b - a, T, 0, (a + b) / 2, 0, { R, r: .004, along: 'x' }));
  rail(winT, y0 + LH); rail(winB - .17, winB); rail(y0, y0 + .20); rail(.70, .82);
  for (const [a, b] of [[y0 + .20, .70], [.82, winB - .17]]) {
    const h = b - a, c = (a + b) / 2; lf.push(plank(LITE.w, h, .014, 0, c, 0, { R, r: .002 }));
    for (const z of [1, -1]) {
      lf.push(plank(LITE.w - .13, h - .13, .020, 0, c, z * .011, { R, r: .010, seg: 3 }));
      for (const s of [-1, 1]) lf.push(plank(.022, h, .016, s * (LITE.w / 2 - .011), c, z * .016, { R, r: .007 }), plank(LITE.w, .022, .016, 0, c + s * (h / 2 - .011), z * .016, { R, r: .007 }));
    }
  }
  lf.push(plank(LITE.bar, LITE.h, .030, 0, LITE.y, 0, { R, r: .007 }), plank(LITE.w, LITE.bar, .032, 0, LITE.y - .01, 0, { R, r: .007 }));
  for (const z of [1, -1]) for (const s of [-1, 1]) lf.push(plank(.018, LITE.h, .014, s * (LITE.w / 2 - .009), LITE.y, z * .017, { R, r: .006 }), plank(LITE.w, .018, .014, 0, LITE.y + s * (LITE.h / 2 - .009), z * .017, { R, r: .006 }));
  const hinge = new THREE.Group(); hinge.position.set(W / 2, 0, .052); group.add(hinge);
  const leaf = new THREE.Group(); leaf.position.x = -W / 2; hinge.add(leaf);
  leaf.add(new THREE.Mesh(mergeGeometries(lf), woodMat));

  // cristales antiguos: queda uno roto y otro que falta
  if (glass) {
    const gm = new THREE.MeshPhysicalMaterial({ color: '#dff', roughness: .06, metalness: 0, transparent: true, opacity: .13, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false });
    const cw = (LITE.w - LITE.bar) / 2 - .018, ch = (LITE.h - LITE.bar) / 2 - .018;
    const at = (sx, sy, shape) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), gm); m.position.set(sx * (LITE.bar / 2 + cw / 2), LITE.y - .01 + sy * (LITE.bar / 2 + ch / 2), .002); m.renderOrder = 4; leaf.add(m); };
    const full = () => { const s = new THREE.Shape(); s.moveTo(-cw / 2, -ch / 2); s.lineTo(cw / 2, -ch / 2); s.lineTo(cw / 2, ch / 2); s.lineTo(-cw / 2, ch / 2); return s; };
    at(-1, 1, full()); at(1, -1, full());
    const b = new THREE.Shape(); b.moveTo(-cw / 2, -ch / 2); b.lineTo(cw / 2, -ch / 2); b.lineTo(cw / 2, -ch * .1); b.lineTo(cw * .12, -ch * .22); b.lineTo(-cw * .02, ch * .12); b.lineTo(-cw * .2, -ch * .05); b.lineTo(-cw / 2, ch * .32); at(-1, -1, b);
  }

  // herrajes de latón: escudo, pomo torneado, bocallave y bisagras
  const hx = -W / 2 + .085, hy = 1.02;
  const add = (g, x, y, z, rx = 0) => { const m = new THREE.Mesh(g, metal); m.position.set(x, y, z); m.rotation.x = rx; leaf.add(m); return m; };
  for (const z of [1, -1]) {
    const pl = new RoundedBoxGeometry(.052, .235, .007, 3, .003); add(pl, hx, hy - .035, z * (T / 2 + .003));
    const prof = [[0, 0], [.021, 0], [.021, .004], [.0105, .007], [.0095, .026], [.013, .031], [.027, .039], [.0325, .051], [.031, .063], [.022, .072], [.010, .0755], [0, .076]].map(([a, b]) => new THREE.Vector2(a, b));
    add(new THREE.LatheGeometry(prof, 36), hx, hy, z * (T / 2 + .006), z * Math.PI / 2);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(.0068, 20), new THREE.MeshBasicMaterial({ color: '#050403' })); hole.position.set(hx, hy - .098, z * (T / 2 + .0072)); if (z < 0) hole.rotation.y = Math.PI; leaf.add(hole);
    for (const y of [.068, -.138]) add(new THREE.SphereGeometry(.0045, 12, 8), hx, hy + y, z * (T / 2 + .0062));
  }
  for (const y of [.26, 1.14, H - .24]) { const c = new THREE.CylinderGeometry(.0095, .0095, .105, 14); add(c, W / 2 + .001, y, T / 2 + .004); for (const s of [-1, 1]) add(new THREE.SphereGeometry(.0105, 12, 8), W / 2 + .001, y + s * .055, T / 2 + .004); }
  group.traverse((m) => { if (m.isMesh && !m.material.transparent) m.castShadow = m.receiveShadow = true; });

  const hit = new THREE.Mesh(new THREE.BoxGeometry(W + .5, H + .4, .5), new THREE.MeshBasicMaterial({ visible: false })); hit.position.set(0, H / 2 + .1, .1); group.add(hit);
  return { group, hinge, leaf, frame, hit, set(o) { hinge.rotation.y = o * OPEN_ANGLE; } };
}

/* luz que cruza el hueco (y los cristales) y cae sobre el suelo: se resuelve en cada píxel, con penumbra */
export const BEAM = /* glsl */`
  uniform mat4 uDoorInv; uniform vec3 uBeamDir; uniform float uOpenA;
  float rectS(vec2 p, vec2 c, vec2 h, float s){ vec2 q = smoothstep(h + s, h - s, abs(p - c)); return q.x * q.y; }
  float doorBeam(vec3 P){
    vec3 l = (uDoorInv * vec4(P, 1.)).xyz; if (l.z < .0) return 0.;
    vec3 s = mat3(uDoorInv) * uBeamDir; float t = -l.z / s.z; if (t < 0.) return 0.; vec2 h = l.xy + s.xy * t; float f = .006 + t * .022;
    float all = rectS(h, vec2(0., ${(H / 2).toFixed(3)}), vec2(${(W / 2).toFixed(3)}, ${(H / 2).toFixed(3)}), f);
    float edge = ${(W / 2).toFixed(3)} - ${W.toFixed(3)} * max(cos(uOpenA), 0.); float free = 1. - smoothstep(edge - f, edge + f, h.x); if (uOpenA > 1.5) free = 1.;
    float pw = ${((LITE.w - LITE.bar) / 4).toFixed(4)}, ph = ${((LITE.h - LITE.bar) / 4).toFixed(4)}, win = 0.;
    vec2 w = abs(h - vec2(0., ${(LITE.y - .01).toFixed(3)})); win = rectS(w, vec2(pw + ${(LITE.bar / 2).toFixed(4)}, ph + ${(LITE.bar / 2).toFixed(4)}), vec2(pw, ph) - .01, f);
    return all * max(free * smoothstep(.02, .14, uOpenA), win * smoothstep(1.2, .0, uOpenA)) * exp(-t * .05); }`;

/* el otro lado: cada píxel del hueco lanza un rayo al otro mundo, así que hay perspectiva y paralaje de verdad */
export function makePortal(kind, uniforms) {
  const u = { uOpen: { value: 0 }, uKickT: { value: -99 }, uGain: { value: 1 }, uYaw: { value: 0 }, ...uniforms };
  const m = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: 'varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vW; varying vec2 vUv; uniform float uOpen, uKickT, uGain, uYaw; ${NOISE} ${{ summer: SUMMER, night: NIGHT, sea: SEA, desert: DESERT }[kind]}
      vec2 rip(vec2 p){ return (texture2D(tNoise, p * .22 + uTime * .010).rg + texture2D(tNoise, p.yx * .61 - uTime * .017).gr - 1.) ; }
      ${kind === 'sea' || kind === 'desert' ? '' : kind === 'summer' ? `
      vec3 world(vec3 ro, vec3 rd){
        vec3 c = summerSky(rd, 1.);
        if (rd.y < -.004) { float t = ro.y / -rd.y; vec2 p = ro.xz + rd.xz * t; vec2 r = rip(p) * .10 / (1. + t * .05); vec3 rr = normalize(vec3(rd.x + r.x, -rd.y + abs(r.y) * .5, rd.z)); vec3 sk = summerSky(rr, 1.); float f = mix(.35, 1., pow(1. + rd.y, 3.));
          c = mix(vec3(.03, .20, .24), sk, f); c = mix(c, vec3(.74, .86, .96), 1. - exp(-t * .006)); }
        // tres franjas de hierba a distinta distancia
        for (int i = 2; i >= 0; i--) { float f = float(i), z = 1.4 + f * 3.4; float t = (ro.z + z) / -rd.z; if (t < 0.) continue; vec3 q = ro + rd * t; float x = q.x * (5.5 - f) + f * 31. + sin(uTime * 1.1 + q.x * 2.) * .12 * max(q.y, 0.) * 3.;
          float b = 0.; for (int k = 0; k < 3; k++) { float X = x * (1. + float(k) * .63) + float(k) * 7.; float id = floor(X); vec2 h = hash2(vec2(id, f + float(k) * 9.)); float bx = fract(X) - .5 - (h.x - .5) * .5 - (h.y - .5) * q.y * 1.6; float top = (.16 + h.x * .42) * smoothstep(.36, .62, textureLod(tNoise, vec2(q.x * .05 + f * .3, .4), 0.).r + .12 * f) * (1. + f * .3); b = max(b, smoothstep(.0, .05, (1. - q.y / max(top, .001)) * .30 - abs(bx)) * step(-.05, q.y)); }
          vec3 g = mix(vec3(.05, .16, .03), vec3(.50, .74, .16), clamp(q.y * 2.1, 0., 1.)); g = mix(g, vec3(.6, .78, .86), f * .16); c = mix(c, g, b); }
        return c; }` : `
      vec3 world(vec3 ro, vec3 rd){
        vec3 c = nightSky(rd, 1.);
        if (rd.y < -.004) { float t = ro.y / -rd.y; vec2 p = ro.xz + rd.xz * t; vec2 r = rip(p) * .07 / (1. + t * .06); vec3 rr = normalize(vec3(rd.x + r.x, -rd.y + abs(r.y) * .5, rd.z)); vec3 sk = nightSky(rr, 1.); float f = mix(.45, 1., pow(1. + rd.y, 3.));
          float e = texture2D(tNoise, p * .034).r; float w = abs(e - .5); float rim = smoothstep(.022, .008, w) * smoothstep(40., 8., t); float gl = exp(-max(w - .01, 0.) * 22.);
          c = sk * f + vec3(.02, .55, .75) * gl * .85 * smoothstep(60., 6., t); c = mix(c, vec3(.05, .035, .10) + sk * .12, rim); c = mix(c, vec3(.16, .05, .24), 1. - exp(-t * .012)); }
        return c; }`}
      void main(){
        vec3 rd = normalize(vW - cameraPosition); vec2 e2 = min(vUv, 1. - vUv) * vec2(${W.toFixed(2)}, ${H.toFixed(2)}); float e = min(e2.x, e2.y);
        // la membrana tiembla cerca del marco y al moverla
        float age = uTime - uKickT, d = length((vUv - vec2(.5, .46)) * vec2(1., 2.)); float wv = sin((d - age * 1.1) * 26.) * exp(-abs(d - age * 1.1) * 5.) * exp(-age * 1.6) * step(0., age);
        vec2 n = (texture2D(tNoise, vUv * vec2(.5, 1.) + uTime * .012).rg - .5) * exp(-e * 30.) * .05 + wv * .05 * normalize(vUv - vec2(.5, .46) + 1e-4);
        rd += vec3(n, 0.); ${kind === 'sea' ? 'rd.y = rd.y * 1.5 + .10;' : kind === 'desert' ? 'rd.y = rd.y * 1.25 + .055;' : 'rd.y = rd.y * 1.35 + .075;'} { float th = uYaw; rd.xz = vec2(rd.x * cos(th) + rd.z * sin(th), rd.z * cos(th) - rd.x * sin(th)); }${kind === 'night' ? ' rd.xy *= vec2(1.5, 1.25);' : ''} vec3 c = world(cameraPosition, normalize(rd));
        c += ${{ summer: 'vec3(1., .80, .48)', night: 'vec3(.52, .40, 1.)', sea: 'vec3(.30, .95, 1.)', desert: 'vec3(1., .62, .30)' }[kind]} * (exp(-e * 60.) * 1.3 + abs(wv) * .5) * uOpen;
        ${kind === 'desert' ? 'c *= exp(length(vW - cameraPosition) * vec3(.112, .040, .033)); c = max(c - vec3(.0, .10, .13), 0.);' : ''}
        gl_FragColor = vec4(c * uGain, 1.); }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), m); mesh.position.set(0, H / 2, 0); mesh.layers.enableAll();
  return { mesh, u };
}
