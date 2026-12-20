import * as THREE from 'three';
import { GLSL_NOISE, makeRenderer, makeComposer, frame, makeWater, woodTexture, makeDoor, makeSparks, disposeAll } from './lib.js';

/* Skin «Galaxia»: pozas que brillan sobre terrazas de roca oscura, bajo una galaxia espiral enorme.
   Una puerta de madera plantada en la poza grande; al abrirla, dentro hay otro espacio. */

/* ---------------------------------------------------------------- ruido en JS para el terreno */
function makeNoise(seed = 7) {
  const P = new Uint8Array(512); const p = [...Array(256).keys()];
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  const g = (h, x, y) => ((h & 1) ? x : -x) + ((h & 2) ? y : -y);
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const n2 = (x, y) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255; x -= Math.floor(x); y -= Math.floor(y);
    const u = f(x), v = f(y), A = P[X] + Y, B = P[X + 1] + Y;
    return (1 - v) * ((1 - u) * g(P[A], x, y) + u * g(P[B], x - 1, y)) + v * ((1 - u) * g(P[A + 1], x, y - 1) + u * g(P[B + 1], x - 1, y - 1));
  };
  return (x, y, oct = 5) => { let v = 0, a = 0.5, fr = 1; for (let i = 0; i < oct; i++) { v += a * n2(x * fr, y * fr); fr *= 2.03; a *= 0.5; } return v; };
}

const DOOR = new THREE.Vector3(0.55, -0.06, 0);

function terrainHeight(noise, x, z) {
  const r = Math.hypot(x, z);
  // terrazas: el ruido se escalona en planos lisos con bordes suaves
  const n = noise(x * 0.11 + 3.1, z * 0.11 - 1.7, 5) * 1.6 + 0.5;
  const steps = n * 4, fl = Math.floor(steps), fr = steps - fl;
  let h = (fl + THREE.MathUtils.smoothstep(fr, 0.72, 0.95)) * 0.13 + 0.03;
  h += noise(x * 0.9, z * 0.9, 3) * 0.05;
  // pozas pequeñas sueltas
  const sp = noise(x * 0.23 - 5.3, z * 0.23 + 2.2, 3);
  h -= THREE.MathUtils.smoothstep(sp, 0.1, 0.2) * 0.55;
  // la poza grande donde está la puerta (una elipse algo irregular)
  const dx = (x - DOOR.x) / 6.2, dz = (z - 0.8) / 3.4;
  const wob = noise(x * 0.35, z * 0.35, 3) * 0.35;
  const pool = 1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dz) + wob, 0.78, 1.02);
  h = THREE.MathUtils.lerp(h, -0.4, pool);
  // el horizonte se levanta en crestas bajas
  h += THREE.MathUtils.smoothstep(r, 26, 60) * (1.2 + noise(x * 0.05, z * 0.05, 3) * 2.2);
  // delante de la cámara, roca casi a ras del agua
  return h;
}

const RAW = /raw/.test(location.search);
export async function mount(canvas) {
  const renderer = makeRenderer(canvas, { exposure: 0.95 });
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#150b2c', 0.022);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 400);
  const noise = makeNoise(11);

  /* ---------------------------------------------------------------- cielo */
  const GAL = new THREE.Vector3(-0.2, 0.34, -1).normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uGal: { value: GAL }, uOpen: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOpen; uniform vec3 uGal; varying vec3 vD;
      ${GLSL_NOISE}
      vec3 flare(vec3 d, vec3 s, float k){
        vec3 su = normalize(cross(s, vec3(0,1,0))), sv = cross(su, s);
        vec2 l = vec2(dot(d, su), dot(d, sv)) * 400.; float c = dot(d, s); if (c < .99) return vec3(0);
        float core = .9 / (dot(l, l) + .6);
        float rays = exp(-abs(l.x) * 2.2) * exp(-abs(l.y) * .07) + exp(-abs(l.y) * 2.2) * exp(-abs(l.x) * .07);
        return vec3(.78, .7, 1.) * (core * 2. + rays * .9) * k;
      }
      void main(){
        vec3 d = normalize(vD);
        float y = d.y;
        // fondo: violeta profundo que se aclara hacia el horizonte
        vec3 col = mix(vec3(.07, .025, .14), vec3(.008, .004, .025), smoothstep(-.02, .45, y));
        col += vec3(.3, .1, .5) * exp(-max(y, 0.) * 14.) * .35;
        // nebulosa: velos de polvo azul y magenta
        float n = fbm3(d * 2.4 + vec3(0., 0., uTime * .004));
        float n2 = fbm3(d * 5.1 - vec3(uTime * .003));
        col += vec3(.2, .07, .42) * pow(n, 4.) * 1.4 + vec3(.04, .12, .4) * pow(n2, 5.) * 1.8;
        // galaxia espiral, inclinada, girando muy despacio
        vec3 g = uGal, gu = normalize(cross(g, vec3(.15, 1, 0))), gv = cross(gu, g);
        float cg = dot(d, g);
        vec2 q = vec2(dot(d, gu), dot(d, gv)) / (1. + cg) * 2.;
        float tilt = .58, ca = cos(.5), sa = sin(.5);
        q = mat2(ca, -sa, sa, ca) * q; q.y /= tilt;
        float r = length(q) / .5, th = atan(q.y, q.x) - uTime * .012;
        float warp = fbm(q * 2.6 + vec2(uTime * .003)) * 2.2;
        float arms = .5 + .5 * cos(2. * (th + 3.4 * log(r + .02)) + warp);
        float arms2 = .5 + .5 * cos(2. * (th + 3.4 * log(r + .02)) + warp + 1.2);
        float disk = exp(-r * 3.4) * smoothstep(1.05, .25, r);
        float dust = smoothstep(.42, .78, fbm(q * 7. + vec2(cos(th), sin(th)) * 1.3 + warp));
        float knots = smoothstep(.62, .9, fbm(q * 18. + warp)) * pow(arms, 2.);
        float gal = disk * (pow(arms, 3.) * 1.5 + .06 + knots * 1.2) * (1. - dust * .7 * smoothstep(.05, .35, r));
        vec3 gcol = mix(vec3(.32, .26, .95), vec3(.86, .32, 1.), smoothstep(.9, .35, r));
        gcol = mix(gcol, vec3(1., .78, .88), smoothstep(.38, .02, r));
        col += gcol * gal * 1.1 * step(-1., cg);
        col += vec3(.95, .45, 1.) * pow(arms2, 10.) * exp(-r * 1.7) * smoothstep(1.3, .5, r) * .9;   // bordes neón de los brazos
        col += vec3(1., .86, .9) * (exp(-r * r * 90.) * 1.1 + exp(-r * 9.) * .3);                   // núcleo
        col += vec3(.85, .7, 1.) * fbm(q * 40.) * disk * .25;                                     // grumos de estrellas
        // estrellas
        col += starField(d, 90., .05, uTime) * 1.2 + starField(d, 220., .06, uTime * 1.3) * .5;
        col += flare(d, normalize(vec3(-.86, .28, -.9)), 1.) + flare(d, normalize(vec3(.62, .55, -.8)), .8)
             + flare(d, normalize(vec3(.12, .12, -1.)), .5) + flare(d, normalize(vec3(-.3, .7, -.7)), .45);
        col *= smoothstep(-.25, .02, y) * .9 + .1;
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 64, 32), skyMat);
  sky.renderOrder = -1; scene.add(sky);

  /* ---------------------------------------------------------------- terreno de roca */
  const SIZE = 140, SEG = 320, HT = 256;
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(noise, pos.getX(i), pos.getZ(i)));
  tg.computeVertexNormals();
  // mapa de alturas para que el agua sepa dónde está la orilla
  const RANGE = [-0.6, 0.6], hd = new Uint8Array(HT * HT * 4);
  for (let j = 0; j < HT; j++) for (let i = 0; i < HT; i++) {
    const x = (i / (HT - 1) - 0.5) * SIZE * 0.4, z = (j / (HT - 1) - 0.5) * SIZE * 0.4;
    const v = THREE.MathUtils.clamp((terrainHeight(noise, x, z) - RANGE[0]) / (RANGE[1] - RANGE[0]), 0, 1) * 255;
    hd.set([v, v, v, 255], (j * HT + i) * 4);
  }
  const heightTex = new THREE.DataTexture(hd, HT, HT); heightTex.needsUpdate = true; heightTex.magFilter = THREE.LinearFilter; heightTex.minFilter = THREE.LinearFilter;

  const GLOW = new THREE.Color('#47ecff');
  const rockU = { uTime: { value: 0 }, uGlow: { value: GLOW }, uOpen: { value: 0 }, uDoor: { value: DOOR } };
  const rockMat = new THREE.MeshStandardMaterial({ color: '#2a2744', roughness: 0.42, metalness: 0.05, flatShading: false });
  rockMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, rockU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform float uTime, uOpen; uniform vec3 uGlow, uDoor;\n${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rn = fbm(vWP.xz * 1.7);
        diffuseColor.rgb *= .7 + rn * .55;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.16, .14, .3), smoothstep(.55, .8, fbm(vWP.xz * .4 + 7.)));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float wl = exp(-max(vWP.y, 0.) * 70.) * step(-.03, vWP.y) * (.75 + .25 * sin(uTime * .8 + vWP.x * .7 + vWP.z * .5));
        totalEmissiveRadiance += uGlow * wl * .9;
        totalEmissiveRadiance += vec3(.6, .8, 1.) * uOpen * .25 * exp(-length(vWP.xz - uDoor.xz) * 1.8) * smoothstep(-.1, .15, vWP.y);`);
  };
  const terrain = new THREE.Mesh(tg, rockMat); scene.add(terrain);

  // rocas sueltas facetadas cerca de las orillas
  const boulderGeo = new THREE.IcosahedronGeometry(1, 3);
  { const p = boulderGeo.attributes.position; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i); v.multiplyScalar(1 + noise(v.x * 1.6, v.y * 1.6 + v.z, 3) * 0.35); p.setXYZ(i, v.x, v.y * 0.6, v.z); } boulderGeo.computeVertexNormals(); }
  const boulderMat = rockMat.clone(); boulderMat.roughness = 0.75; boulderMat.onBeforeCompile = rockMat.onBeforeCompile;
  const boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, 70);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(); let k = 0, tries = 0;
    while (k < 70 && tries < 4000) { tries++;
      const x = (Math.random() - 0.5) * 34, z = -Math.random() * 26 + 7;
      const h = terrainHeight(noise, x, z);
      if (h < 0.02 || h > 0.5 || Math.hypot(x - DOOR.x, z) < 2.5) continue;
      const sc = 0.15 + Math.random() ** 2 * 0.9;
      q.setFromEuler(new THREE.Euler(Math.random() * 0.4, Math.random() * 6, Math.random() * 0.4));
      m.compose(new THREE.Vector3(x, h - sc * 0.15, z), q, s.set(sc * (1 + Math.random()), sc, sc * (1 + Math.random())));
      boulders.setMatrixAt(k++, m);
    } boulders.count = k; }
  scene.add(boulders);

  /* ---------------------------------------------------------------- agua */
  const water = makeWater({ size: SIZE * 0.4, resolution: 1024, color: '#0e2c52', deep: '#06102a', glow: '#47ecff', glowAmt: 1, heightTex, heightRange: RANGE, distort: 0.03, fresnel: [0.55, 1], tint: 0.35 });
  water.mesh.position.y = 0;
  water.u.uDoor.value.copy(DOOR); water.u.uPortal.value.set('#bfe4ff');
  scene.add(water.mesh);

  /* ---------------------------------------------------------------- puerta */
  const woodMap = woodTexture({ base: '#4b3a3a', dark: '#2a1f24', light: '#6b5552', seed: 9 });
  const frameMat = new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.62, color: '#9a8c9a' });
  const leafMat = new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.55, color: '#8f8090' });
  const brass = new THREE.MeshStandardMaterial({ color: '#d7b36d', metalness: 1, roughness: 0.3 });
  const door = makeDoor({ W: 1.02, H: 2.3, frameW: 0.13, frameD: 0.18, leafT: 0.055, frameMat, leafMat, metal: brass, hingeRight: true });
  door.group.position.copy(DOOR); door.group.rotation.y = -0.12; scene.add(door.group);

  // el otro lado: un espacio profundo que se ve con perspectiva propia
  const portalMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
    vertexShader: `varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOpen; varying vec3 vW; varying vec2 vUv;
      ${GLSL_NOISE}
      void main(){
        vec3 d = normalize(vW - cameraPosition);
        // otro cielo: dorado y blanco, girado respecto al de fuera
        vec3 dd = vec3(d.x * .8 + d.z * .6, d.y, -d.x * .6 + d.z * .8);
        float n = fbm3(dd * 14. + vec3(uTime * .05, 0., 0.)), n2 = fbm3(dd * 26. - uTime * .03);
        vec3 col = vec3(.01, .015, .05) + vec3(1., .6, .3) * pow(n, 5.) * 9. + vec3(.3, .6, 1.) * pow(n2, 5.) * 8. + vec3(.9, .4, 1.) * pow(fbm3(dd * 8. + 4.), 6.) * 10.;
        col += starField(dd, 260., .12, uTime * 2.) * 2.4 + starField(dd, 700., .1, uTime) * 1.2;
        float core = exp(-length((vUv - vec2(.5, .62)) * vec2(1.6, 1.)) * 3.2);
        col += vec3(1., .95, .85) * core * .35;
        // borde de luz en el canto del hueco
        vec2 e = min(vUv, 1. - vUv); float edge = exp(-min(e.x * 2.2, e.y) * 40.);
        col += vec3(.75, .95, 1.) * edge * 1.4;
        col *= .18 + uOpen * .34;
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(door.W, door.H), portalMat);
  portal.position.set(0, door.H / 2, -0.035); door.group.add(portal);

  // luz que sale de la puerta
  const doorLight = new THREE.PointLight('#cfe6ff', 0, 6, 2); doorLight.position.set(0, 1.1, 0.7); door.group.add(doorLight);
  const leakLight = new THREE.PointLight('#a8f4ff', 1.2, 4, 2); leakLight.position.set(0, 0.2, 0.4); door.group.add(leakLight);

  /* ---------------------------------------------------------------- luces */
  scene.add(new THREE.HemisphereLight('#6d4bb8', '#0c0a1c', 0.9));
  const rim = new THREE.DirectionalLight('#c79bff', 1.6); rim.position.copy(GAL).multiplyScalar(30); scene.add(rim);
  const fill = new THREE.DirectionalLight('#8f86ff', 0.55); fill.position.set(-3, 3, 10); scene.add(fill);
  const doorFill = new THREE.SpotLight('#b7a3ff', 7, 18, 0.16, 0.8, 1.2); doorFill.position.set(-2.5, 3.2, 9); doorFill.target.position.copy(DOOR).add(new THREE.Vector3(0, 1.2, 0)); scene.add(doorFill, doorFill.target);

  /* ---------------------------------------------------------------- chispas */
  const dust = makeSparks({ count: 520, spread: [40, 5, 30], center: [0, 2.2, -6], color: '#d9c8ff', size: 7,
    vertex: `p.x += sin(uTime * .1 + seed * 40.) * .4; p.y += sin(uTime * .15 + seed * 20.) * .25 + mod(uTime * .03 * seed, 1.);
             a = .35 + .65 * (.5 + .5 * sin(uTime * (1. + seed * 3.) + seed * 50.));` });
  scene.add(dust.points);
  const burst = makeSparks({ count: 120, spread: [door.W * 0.9, door.H * 0.9, 0.1], center: [0, door.H / 2, 0], color: '#e8f6ff', size: 3.5,
    vertex: `float life = fract(uTime * (.08 + seed * .12) + seed * 7.);
             p.z += life * (3.5 + seed * 4.); p.x += sin(seed * 30. + life * 6.) * life * 1.2; p.y += (seed - .5) * life * 1.4 + life * .3;
             a = uOpen * smoothstep(.05, .25, life) * (1. - life) * .8;` });
  door.group.add(burst.points);

  /* ---------------------------------------------------------------- posproceso */
  const post = makeComposer(renderer, scene, camera, { bloom: [0.5, 0.3, 0.9], grain: 0.035, vignette: 0.55, chroma: 0.0003 });

  const base = new THREE.Vector3(), aim = new THREE.Vector3();
  function resize() {
    const portrait = frame(camera, renderer, post, { desktopShift: -0.14, mobileShift: 0.1, fovDesk: 38, fovMob: 58 });
    base.set(portrait ? 0.2 : -1.2, portrait ? 1.2 : 1.05, portrait ? 9.5 : 10.5);
    aim.set(portrait ? 0.4 : 0.2, portrait ? 2.0 : 1.7, 0);
  }
  resize();

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hit = new THREE.Mesh(new THREE.PlaneGeometry(door.W + 0.4, door.H + 0.3), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(0, door.H / 2, 0.05); door.group.add(hit);
  function pick(x, y) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects([hit, door.leaf], true).length > 0;
  }

  const lookS = new THREE.Vector2(); let lastO = 0, kickT = -100;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function update(o, t, look, kick) {
    door.hinge.rotation.y = o * 1.18;
    const oc = Math.min(1, o);
    if (Math.abs(o - lastO) > 0.02 && kickT < t - 1.5) kickT = t;
    lastO = o;
    for (const u of [skyMat.uniforms, portalMat.uniforms, rockU, water.u, dust.u, burst.u]) { u.uTime.value = t; if (u.uOpen) u.uOpen.value = oc; }
    water.u.uKickT.value = kickT; water.u.uKick.value = 1;
    doorLight.intensity = oc * 4; leakLight.intensity = 1.2 * (1 - oc) + 0.4;
    post.bloom.strength = 0.5 + oc * 0.25;
    post.film.uniforms.uFlash.value = kick * 0.05;
    const k = reduce ? 0 : 1;
    lookS.lerp(look, 0.04);
    camera.position.set(base.x + lookS.x * 0.7 * k + Math.sin(t * 0.07) * 0.25 * k, base.y - lookS.y * 0.25 * k + Math.sin(t * 0.11) * 0.05 * k, base.z - oc * 0.5);
    camera.lookAt(aim.x, aim.y + Math.sin(t * 0.09) * 0.03 * k, aim.z);
    if (RAW) renderer.render(scene, camera); else post.render(t);
  }
  return { update, resize, pick, theme: 'dark', dispose: () => { disposeAll(scene, post.composer, renderer); heightTex.dispose(); } };
}
