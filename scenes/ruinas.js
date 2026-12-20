import * as THREE from 'three';
import { GLSL_NOISE, makeRenderer, makeComposer, frame, makeWater, woodTexture, makeDoor, makeSparks, disposeAll } from './lib.js';

/* Skin «Ruinas»: tarde de verano, agua quieta entre ruinas de piedra con musgo y cúmulos enormes.
   Una puerta vieja de pintura verde desconchada; por su ventanita rota ya se ve otro cielo, de anochecer. */

const RAW = /raw/.test(location.search);
const DOOR = new THREE.Vector3(0.9, -0.04, 0);
const SUN = new THREE.Vector3(-0.6, 0.6, 0.45).normalize();

function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export async function mount(canvas) {
  const renderer = makeRenderer(canvas, { exposure: 1.0, shadows: true });
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#b7d3ee', 45, 200);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 500);
  const R = rng(17);

  /* ---------------------------------------------------------------- cielo con nubes de anime */
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uSun: { value: SUN }, uOpen: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOpen; uniform vec3 uSun; varying vec3 vD;
      ${GLSL_NOISE}
      void main(){
        vec3 d = normalize(vD); float y = max(d.y, 0.);
        vec3 zen = vec3(.03, .2, .6), hor = vec3(.45, .7, .95);
        vec3 col = mix(hor, zen, pow(smoothstep(0., .7, y), .7));
        col = mix(col, vec3(.86, .9, .95), exp(-y * 22.) * .7);
        float sd = max(dot(d, uSun), 0.);
        col += vec3(1., .92, .78) * (pow(sd, 600.) * 6. + pow(sd, 24.) * .25);
        // velo de anochecer cuando la puerta está abierta
        col = mix(col, col * vec3(.82, .72, .95), uOpen * .25);
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), skyMat));

  // cúmulos: planos lejanos con una forma de coliflor y sombreado de dos tonos, como en el anime
  const cloudMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uSun: { value: SUN }, uOpen: { value: 0 } },
    vertexShader: `attribute float seed; varying vec2 vUv; varying float vSeed; void main(){ vUv = uv; vSeed = seed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOpen; uniform vec3 uSun; varying vec2 vUv; varying float vSeed;
      ${GLSL_NOISE}
      float dens(vec2 p){
        // torre de cúmulo: bultos redondos apilados, más anchos abajo, con base plana
        float d = -1.;
        for (int i = 0; i < 14; i++){
          float fi = float(i), lv = fi / 13.;
          float hy = .18 + lv * .62 * (.75 + .25 * hash11(vSeed * 5. + fi));
          float spread = mix(.36, .1, lv);
          vec2 c = vec2(.5 + (hash11(vSeed * 13. + fi) - .5) * 2. * spread, hy);
          float r = mix(.16, .08, lv) * (.7 + hash11(vSeed * 3. + fi * 5.) * .6);
          d = max(d, 1. - length((p - c) * vec2(1., 1.05)) / r);
        }
        d += (fbm(p * 10. + vSeed * 10.) - .5) * .35 + (fbm(p * 30. + vSeed * 4.) - .5) * .12;
        d *= smoothstep(.1, .2, p.y);
        return d;
      }
      void main(){
        vec2 p = vUv; p.x += sin(uTime * .01 + vSeed * 9.) * .004;
        float d = dens(p);
        float a = smoothstep(.0, .04, d);
        if (a < .01) discard;
        // luz desde arriba a la izquierda: se mira la densidad hacia el sol
        float lit = clamp((d - dens(p + vec2(-.03, .045))) * 6. + .55, 0., 1.);
        lit = smoothstep(.35, .62, lit);
        vec3 shade = vec3(.56, .62, .82), light = vec3(1., .97, .94), warm = vec3(1., .86, .84);
        vec3 col = mix(shade, light, lit);
        col = mix(col, warm, smoothstep(.22, .0, p.y - .12) * lit * .5);
        col = mix(col, col * vec3(.9, .78, .95), uOpen * .2);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  {
    const placements = [[-46, -4, -120, 110, 0.31], [52, -6, -150, 80, 0.72], [10, -10, -175, 46, 0.55], [-95, -6, -160, 70, 0.9], [100, -4, -140, 50, 0.13]];
    for (const [x, y, z, s, sd] of placements) {
      const g = new THREE.PlaneGeometry(s, s);
      g.setAttribute('seed', new THREE.Float32BufferAttribute(new Array(4).fill(sd), 1));
      const m = new THREE.Mesh(g, cloudMat); m.position.set(x, y + s * 0.5, z); m.lookAt(0, y + s * 0.5, 0); m.renderOrder = 1; scene.add(m);
    }
  }

  // montañas lejanas: tiras con la cresta de ruido, perdidas en la bruma
  for (const [z, hgt, col, seed] of [[-110, 9, '#6f86b3', 3], [-80, 5.5, '#5a7aa5', 8]]) {
    const g = new THREE.PlaneGeometry(400, 1, 240, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), top = p.getY(i) > 0;
      const h = hgt * (0.35 + 0.5 * Math.abs(Math.sin(x * 0.021 + seed)) + 0.25 * Math.sin(x * 0.07 + seed * 2) + 0.1 * Math.sin(x * 0.23));
      p.setY(i, top ? h : -2);
    }
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, fog: true })); m.position.set(0, 0, z); scene.add(m);
  }

  /* ---------------------------------------------------------------- islotes de hierba bajo el agua y encima */
  const groundGeo = new THREE.PlaneGeometry(120, 120, 220, 220); groundGeo.rotateX(-Math.PI / 2);
  const islands = [[-5.2, -0.6, 2.6], [-1.6, -2.8, 1.8], [2.7, -0.4, 2.3], [5.4, -1.6, 2.4], [-7.5, 1.6, 1.8], [8.8, -0.2, 2.3], [-3.5, -7, 3], [4, -9, 3.5], [0.9, 0.3, 1.0]];
  const groundH = (x, z) => {
    let h = -0.5 + Math.sin(x * 0.3) * 0.05 + Math.cos(z * 0.4) * 0.05;
    for (const [ix, iz, r] of islands) { const d = Math.hypot(x - ix, (z - iz) * 1.3) / r; h = Math.max(h, 0.16 - d * d * 0.55 + Math.sin(x * 3 + z * 2) * 0.03); }
    return h;
  };
  { const p = groundGeo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, groundH(p.getX(i), p.getZ(i))); groundGeo.computeVertexNormals(); }
  const groundMat = new THREE.MeshStandardMaterial({ color: '#4d7a33', roughness: 0.95 });
  groundMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;\n${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float n = fbm(vWP.xz * 1.3);
        vec3 grass = mix(vec3(.2, .36, .12), vec3(.42, .6, .2), n);
        vec3 mud = vec3(.32, .3, .22);
        diffuseColor.rgb = mix(mud, grass, smoothstep(-.02, .08, vWP.y));`);
  };
  const ground = new THREE.Mesh(groundGeo, groundMat); ground.receiveShadow = true; scene.add(ground);

  /* ---------------------------------------------------------------- ruinas: muros de sillares, columnas y piedras */
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#8d8a80', roughness: 0.92 });
  stoneMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz; vWN = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying vec3 vWN;\n${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float n = fbm(vWP.xy * 3. + vWP.z * 2.);
        diffuseColor.rgb *= .75 + n * .5;
        // musgo en las caras de arriba y en la parte baja, húmeda
        float moss = smoothstep(.55, .85, vWN.y + (fbm(vWP.xz * 4.) - .5) * .8);
        float damp = smoothstep(.5, .0, vWP.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .52, .14) * (.8 + n * .4), moss);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.55, .62, .5), damp);`);
  };
  const stones = [];
  const wall = (x0, z0, len, hgt, ang, ruin = 0.5) => {
    const dir = new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang));
    let y = -0.3, row = 0, ps = -len / 2, pe = len / 2;
    while (y < hgt && pe - ps > 0.5) {
      const cut = (pe - ps) * ruin * (y / hgt) * (0.3 + R() * 0.7);
      let s = ps + cut * R() + (row % 2) * 0.12;
      const end = pe - cut * (1 - R() * 0.5);
      ps = s; pe = end;
      const h = 0.32 + R() * 0.12;
      while (s < end) {
        const w = 0.45 + R() * 0.4;
        if (R() > 0.06 || y < 0.5) stones.push({ p: new THREE.Vector3(x0, y + h / 2, z0).addScaledVector(dir, s + w / 2), s: new THREE.Vector3(w - 0.03, h - 0.025, 0.55 + R() * 0.12), r: ang, j: 0.04 });
        s += w;
      }
      y += h; row++;
    }
  };
  wall(-5.4, -1.4, 4.2, 2.2, 0.15, 0.7);
  wall(-6.8, -0.4, 2.4, 1.6, 1.45, 0.8);
  wall(5.6, -1.6, 3.4, 1.7, -0.2, 0.75);
  wall(7.4, -0.9, 2.0, 2.4, 1.3, 0.5);
  wall(-1.8, -6.5, 4.5, 1.2, 0.05, 0.9);
  wall(3.5, -8.5, 6, 1.0, -0.1, 0.9);
  // columnas rotas
  const pillarGeo = new THREE.CylinderGeometry(0.28, 0.31, 1, 18);
  const pillars = [[-3.2, -3.0, 1.4], [-2.3, -3.2, 0.6], [2.4, -3.6, 1.1], [9.5, -3.8, 2.1]];
  for (const [x, z, h] of pillars) stones.push({ p: new THREE.Vector3(x, h / 2 - 0.3, z), s: new THREE.Vector3(1, h + 0.3, 1), r: R(), j: 0, geo: 'p' });
  const boxGeo = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2);
  { const p = boxGeo.attributes.position; for (let i = 0; i < p.count; i++) { p.setXYZ(i, p.getX(i) * (1 - Math.abs(p.getY(i)) * 0.08), p.getY(i), p.getZ(i) * (1 - Math.abs(p.getY(i)) * 0.06)); } boxGeo.computeVertexNormals(); }
  const blocks = stones.filter((s) => !s.geo), cols = stones.filter((s) => s.geo);
  const mkInst = (geo, list) => {
    const im = new THREE.InstancedMesh(geo, stoneMat, list.length); const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    list.forEach((s, i) => { q.setFromEuler(new THREE.Euler((R() - 0.5) * s.j * 2, s.r + (R() - 0.5) * s.j, (R() - 0.5) * s.j * 2)); m.compose(s.p, q, s.s); im.setMatrixAt(i, m); });
    im.castShadow = im.receiveShadow = true; scene.add(im); return im;
  };
  mkInst(boxGeo, blocks); mkInst(pillarGeo, cols);
  // piedras sueltas
  const rockGeo = new THREE.IcosahedronGeometry(1, 3);
  { const p = rockGeo.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + Math.sin(v.x * 3.1) * 0.12 + Math.sin(v.y * 4.3 + v.z * 2) * 0.1; p.setXYZ(i, v.x * k, v.y * k * 0.55, v.z * k); } rockGeo.computeVertexNormals(); }
  const rocks = new THREE.InstancedMesh(rockGeo, stoneMat, 26);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < 26; i++) {
      const x = (R() - 0.5) * 24, z = -R() * 12 + 2.5; if (Math.hypot(x - DOOR.x, z) < 1.4) { i--; continue; }
      const sc = 0.12 + R() ** 2 * 0.42; q.setFromEuler(new THREE.Euler(0, R() * 6, (R() - 0.5) * 0.3));
      m.compose(new THREE.Vector3(x, -0.05 + sc * 0.12, z), q, s.set(sc * 1.4, sc, sc)); rocks.setMatrixAt(i, m);
    } }
  rocks.castShadow = rocks.receiveShadow = true; scene.add(rocks);

  /* ---------------------------------------------------------------- hierba con viento */
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.025, 0, 0, 0.025, 0, 0, -0.016, 0.33, 0, 0.016, 0.33, 0, 0, 0.62, 0], 3));
  blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]); blade.computeVertexNormals();
  const N = 16000, grass = new THREE.InstancedMesh(blade, null, N);
  const gU = { uTime: { value: 0 } };
  grass.material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, side: THREE.DoubleSide });
  grass.material.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = gU.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime; varying float vH;\n${GLSL_NOISE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz; float hgt = position.y / .62; vH = hgt;
        float w = fbm(ip.xz * .35 + vec2(uTime * .35, uTime * .1)) - .45;
        transformed.x += (w * .9 + sin(uTime * 2.3 + ip.x * 3.) * .06) * hgt * hgt * .55;
        transformed.z += (w * .4) * hgt * hgt * .3;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(.12, .25, .07), vec3(.55, .78, .25), vH);');
  };
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color(); let k = 0, tries = 0;
    const spots = [...islands.map(([x, z, r]) => [x, z, r]), [DOOR.x - 0.9, 0.2, 0.7], [DOOR.x + 0.8, 0.25, 0.7], [-5.4, -0.9, 2.2], [5.6, -1.1, 2]];
    while (k < N && tries < N * 6) { tries++;
      const [ix, iz, r] = spots[Math.floor(R() * spots.length)];
      const a = R() * 6.28, d = Math.sqrt(R()) * r * 1.1, x = ix + Math.cos(a) * d, z = iz + Math.sin(a) * d * 0.8;
      const h = groundH(x, z); if (h < -0.12) continue;
      if (Math.hypot(x - DOOR.x, (z - 0.35) * 1.5) < 0.75) continue;
      q.setFromEuler(new THREE.Euler((R() - 0.5) * 0.4, R() * 6.28, (R() - 0.5) * 0.4));
      const sc = 0.22 + R() * 0.38 * (h < 0 ? 1.2 : 1);
      m.compose(new THREE.Vector3(x, Math.min(h, 0.05) - 0.02, z), q, s.set(sc, sc * (0.8 + R() * 0.8), sc));
      grass.setMatrixAt(k, m); grass.setColorAt(k, c.setHSL(0.24 + R() * 0.06, 0.55, 0.45 + R() * 0.15)); k++;
    } grass.count = k; }
  grass.castShadow = true; grass.receiveShadow = true; scene.add(grass);

  /* ---------------------------------------------------------------- agua */
  const water = makeWater({ size: 120, resolution: 1024, color: '#2b6f93', deep: '#123e5e', glow: '#ffffff', glowAmt: 0, distort: 0.02, fresnel: [0.62, 0.95], tint: 0.22, ripple: 0.7 });
  water.u.uDoor.value.copy(DOOR); water.u.uPortal.value.set('#ff9ad8');
  scene.add(water.mesh);

  /* ---------------------------------------------------------------- puerta */
  const paint = woodTexture({ base: '#5b6b3c', dark: '#3c4826', light: '#788a50', seed: 21,
    peel: { count: 30, size: 14, under: '#8b806a', edge: '#d8d3bc', moss: 16, mossColor: '#557d26' } });
  const frameTex = woodTexture({ base: '#56653a', dark: '#36421f', light: '#6f7f48', seed: 5, w: 256, h: 1024,
    peel: { count: 16, size: 9, under: '#84796a', edge: '#cfc9b2', moss: 10, mossColor: '#4f7a1e' } });
  const leafMat = new THREE.MeshStandardMaterial({ map: paint, roughness: 0.85 });
  const frameMat = new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.9 });
  const iron = new THREE.MeshStandardMaterial({ color: '#7a6248', metalness: 0.7, roughness: 0.6 });
  const W = 1.04, H = 2.3;
  const door = makeDoor({ W, H, frameW: 0.12, frameD: 0.16, leafT: 0.055, frameMat, leafMat, metal: iron, hingeRight: true, knob: 'knob', windowHole: [-0.2, H * 0.73, 0.18, 0.42] });
  door.group.position.copy(DOOR); door.group.rotation.y = -0.18; scene.add(door.group);
  door.group.traverse((m) => { if (m.isMesh) m.castShadow = true; });

  // el otro lado: cielo de anochecer con la Vía Láctea, visto a través del hueco
  const portalMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
    vertexShader: `varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOpen; varying vec3 vW; varying vec2 vUv;
      ${GLSL_NOISE}
      void main(){
        vec3 d = normalize(vW - cameraPosition);
        float y = vUv.y;
        vec3 col = mix(vec3(1., .55, .6), vec3(.32, .2, .55), smoothstep(.0, .45, y));
        col = mix(col, vec3(.05, .05, .2), smoothstep(.4, 1., y));
        // la Vía Láctea en diagonal
        vec2 q = vec2(d.x * 9. + d.y * 4., d.y * 9. - d.x * 3.);
        float band = exp(-pow((q.y - q.x * .35 - 1.5) * .9, 2.));
        float n = fbm(q * 1.8 + 3.), dust = smoothstep(.5, .75, fbm(q * 3.5));
        col += vec3(.9, .78, 1.) * band * (n * .9 + .1) * (1. - dust * .7) * smoothstep(.25, .7, y) * 1.3;
        col += starField(d, 520., .1, uTime * 1.5) * 1.4 * smoothstep(.2, .6, y);
        // horizonte con mar en calma abajo del todo
        float sea = smoothstep(.16, .14, y);
        col = mix(col, vec3(.35, .2, .4) + vec3(1., .6, .6) * .25 * (1. - smoothstep(.0, .14, y)), sea);
        col += vec3(1., .7, .75) * exp(-abs(y - .15) * 40.) * .6;
        vec2 e = min(vUv, 1. - vUv); col += vec3(1., .8, .95) * exp(-min(e.x * 2.2, e.y) * 50.) * 1.2 * uOpen;
        col *= .55 + uOpen * .55;
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(W, H), portalMat);
  portal.position.set(0, H / 2, -0.03); door.group.add(portal);
  const doorLight = new THREE.PointLight('#ff9fd6', 0, 9, 1.8); doorLight.position.set(0, 1.0, 0.6); door.group.add(doorLight);

  /* ---------------------------------------------------------------- luces */
  const sun = new THREE.DirectionalLight('#fff1dc', 3.2); sun.position.copy(SUN).multiplyScalar(30);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10, near: 1, far: 80 });
  scene.add(sun);
  scene.add(new THREE.HemisphereLight('#a9cdf2', '#4b5a3a', 1.1));

  /* ---------------------------------------------------------------- polen y motas del otro lado */
  const pollen = makeSparks({ count: 260, spread: [26, 5, 18], center: [0, 1.8, -3], color: '#fff6dd', size: 4, opacity: 0.8,
    vertex: `p.x += mod(uTime * (.15 + seed * .2) + seed * 30., 26.) - 13.; p.y += sin(uTime * .4 + seed * 30.) * .3;
             a = .5 + .5 * sin(uTime * (1. + seed * 2.) + seed * 40.);` });
  scene.add(pollen.points);
  const motes = makeSparks({ count: 90, spread: [W * 0.8, H * 0.85, 0.1], center: [0, H / 2, 0], color: '#ffb3e6', size: 5,
    vertex: `float life = fract(uTime * (.05 + seed * .08) + seed * 9.);
             p.z += life * (2.5 + seed * 3.); p.x += sin(seed * 30. + life * 5.) * life * .8; p.y += life * (.4 + seed * .6);
             a = uOpen * smoothstep(.0, .15, life) * (1. - life);` });
  door.group.add(motes.points);

  /* ---------------------------------------------------------------- posproceso */
  const post = makeComposer(renderer, scene, camera, { bloom: [0.25, 0.35, 0.95], grain: 0.02, vignette: 0.22, chroma: 0.0002 });

  const base = new THREE.Vector3(), aim = new THREE.Vector3();
  function resize() {
    const portrait = frame(camera, renderer, post, { desktopShift: -0.12, mobileShift: 0.1, fovDesk: 40, fovMob: 60 });
    base.set(portrait ? 0.4 : -1.6, portrait ? 1.0 : 0.75, portrait ? 8 : 8.5);
    aim.set(portrait ? 0.7 : 0.1, portrait ? 1.9 : 1.75, 0);
  }
  resize();

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hit = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.4, H + 0.3), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(0, H / 2, 0.05); door.group.add(hit);
  function pick(x, y) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects([hit, door.leaf], true).length > 0;
  }

  const lookS = new THREE.Vector2(); let lastO = 0, kickT = -100;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const grade = post.film.uniforms.uGrade.value;
  function update(o, t, look, kick) {
    door.hinge.rotation.y = o * 1.2;
    const oc = Math.min(1, o);
    if (Math.abs(o - lastO) > 0.02 && kickT < t - 1.5) kickT = t;
    lastO = o;
    for (const u of [skyMat.uniforms, cloudMat.uniforms, portalMat.uniforms, water.u, pollen.u, motes.u, gU]) { u.uTime.value = t; if (u.uOpen) u.uOpen.value = oc; }
    water.u.uKickT.value = kickT; water.u.uKick.value = 0.8;
    doorLight.intensity = oc * 5;
    sun.intensity = 3.2 - oc * 0.7;
    grade.set(1 - oc * 0.06, 1 - oc * 0.1, 1 + oc * 0.04);
    post.film.uniforms.uFlash.value = kick * 0.04;
    const k = reduce ? 0 : 1;
    lookS.lerp(look, 0.04);
    camera.position.set(base.x + lookS.x * 0.6 * k + Math.sin(t * 0.06) * 0.2 * k, base.y - lookS.y * 0.2 * k + Math.sin(t * 0.1) * 0.04 * k, base.z - oc * 0.35);
    camera.lookAt(aim);
    if (RAW) renderer.render(scene, camera); else post.render(t);
  }
  return { update, resize, pick, theme: 'light', dispose: () => disposeAll(scene, post.composer, renderer) };
}
