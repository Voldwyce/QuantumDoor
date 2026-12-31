import * as THREE from 'three';

/* Los dos mundos, como funciones GLSL que devuelven el color de una dirección.
   Cada escena usa el suyo de cielo y enseña el del otro al abrir la puerta. */

export const NOISE = /* glsl */`
  uniform sampler2D tNoise;
  vec3 nz(vec2 p){ return texture2D(tNoise, p).rgb; }
  float hash1(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec2 hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
`;

/* ---------------------------------------------------------------- verano: cúmulos volumétricos (tools/clouds.c) y sierras en la bruma */
export const SUN = new THREE.Vector3(-0.74, 0.50, 0.46).normalize();
export const SUMMER = /* glsl */`
  uniform sampler2D tClouds; uniform float uTime;
  const vec3 SUN = vec3(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}, ${SUN.z.toFixed(4)});
  float ridge(float a, float s, float k){ float x = a * k + s; return texture2D(tNoise, vec2(x, s * .37)).r * .62 + texture2D(tNoise, vec2(x * 2.7, s * .71)).r * .26 + texture2D(tNoise, vec2(x * 9.1, s * .13)).g * .10 + texture2D(tNoise, vec2(x * 31., s * .53)).g * .035; }
  vec3 summerSky(vec3 d, float mist){
    float y = max(d.y, 0.), az = atan(d.x, -d.z), el = asin(clamp(d.y, -1., 1.));
    float g = pow(clamp(y / .72, 0., 1.), .52);
    vec3 c = mix(vec3(.50, .74, .96), vec3(.028, .17, .56), g);
    c = mix(c, vec3(.92, .95, .98), exp(-y * 13.) * .62);
    float sd = max(dot(d, SUN), 0.); c += vec3(1., .84, .6) * (pow(sd, 6.) * .16 + pow(sd, 60.) * .5);
    float az2 = az - .13 + sin(uTime * .006) * .06;
    vec2 u = vec2((az2 / .0174533 + 75.) / 150., (el / .0174533 + 1.) / 50.);
    u += (texture2D(tNoise, u * vec2(3., 1.) + uTime * .0016).rg - .5) * vec2(.0012, .0030);
    if (u.x > .001 && u.x < .999 && u.y > .002 && u.y < .998) {
      vec3 k = texture2D(tClouds, vec2(u.x, .5 + u.y * .5)).rgb; float a = texture2D(tClouds, vec2(u.x, u.y * .5)).r;
      k = k * k * 2. + a * vec3(.035, .06, .12); float m = smoothstep(.0, .06, u.x) * smoothstep(1., .94, u.x) * smoothstep(1., .93, u.y);
      c = c * (1. - a * m) + k * m * vec3(1.06, 1.03, 1.);
    }
    // cuatro sierras: cuanto más lejos, más azules y claras
    for (int i = 0; i < 4; i++){ float f = float(i), rg = ridge(az, 1.7 + f * 3.1, .16 + f * .09), h = (.150 - .030 * f) * pow(rg, 2.2) + .012 - .003 * f;
      float e = d.y - h, m = smoothstep(.0012, -.0008, e); if (m <= 0.) continue;
      float tx = texture2D(tNoise, vec2(az * (4. + f * 5.) + d.y * 3., d.y * (5. + f * 5.) + f * .3)).g;
      vec3 far = vec3(.42, .62, .86), nr = mix(vec3(.045, .17, .13), vec3(.12, .30, .13), tx);
      vec3 col = mix(far, nr, f / 3.4 * .80) * (.86 + .3 * tx * f / 3.);
      col = mix(col, vec3(.66, .80, .94), exp(-max(d.y, 0.) * (46. + f * 22.)) * (.62 - f * .13) * mist);
      c = mix(c, col, m); }
    return c;
  }
`;

/* ---------------------------------------------------------------- noche: galaxia inclinada con grosor, nebulosas y estrellas */
export const GAL_DIR = new THREE.Vector3(-0.015, 0.245, -1).normalize();
export const NIGHT = /* glsl */`
  uniform sampler2D tGalaxy, tNebula; uniform float uTime;
  const vec3 GD = vec3(${GAL_DIR.x.toFixed(4)}, ${GAL_DIR.y.toFixed(4)}, ${GAL_DIR.z.toFixed(4)});
  vec3 galaxy(vec3 d, float gain){
    float c = dot(d, GD); if (c < .3) return vec3(0);
    vec3 u = normalize(cross(vec3(.0, 1., 0.), GD)), v = cross(GD, u);
    vec2 q = vec2(dot(d, u), dot(d, v)) / c / .50;
    const float ca = .927, sa = .375; q = mat2(ca, sa, -sa, ca) * q;
    float an = uTime * .0045, cr = cos(an), sr = sin(an); vec3 s = vec3(0);
    // tres capas del disco separadas en altura: al mover la cámara el centro se ve con volumen
    for (int i = 0; i < 3; i++){ float z = (float(i) - 1.) * .005; vec2 p = vec2(q.x, (q.y - z) / .40); p = mat2(cr, sr, -sr, cr) * p; vec3 k = texture2D(tGalaxy, p * .5 + .5).rgb; vec2 b = step(abs(p), vec2(1.)); s += k * k * b.x * b.y; }
    s *= .8333;
    float r = length(vec2(q.x, q.y / .62)); s += vec3(1., .80, .58) * (exp(-r * 20.) * 1.1 + exp(-r * 7.) * .16);   // bulbo
    float l = dot(s, vec3(.33)); s = mix(vec3(l), s, 1.6); s = s * s / (s + .16) * 1.12;                                                         // más color
    s += vec3(.36, .20, .95) * exp(-length(vec2(q.x, q.y / .5)) * 2.6) * .13;                                        // halo
    return max(s, 0.) * gain;
  }
  float starCell(vec2 p, float dens, float sz){ vec2 c = floor(p), f = fract(p) - .5; vec2 h = hash2(c); if (h.x > dens) return 0.; vec2 o = (hash2(c + 17.) - .5) * .7; float r = length(f - o); return smoothstep(sz, 0., r) * (.2 + pow(h.y, 5.) * 3.) * (.75 + .25 * sin(uTime * (1. + h.y * 3.) + h.x * 90.)); }
  vec3 nightSky(vec3 d, float stars){
    float y = max(d.y, 0.), az = atan(d.x, -d.z), el = asin(clamp(d.y, -1., 1.));
    vec3 c = mix(vec3(.060, .016, .125), vec3(.004, .004, .020), pow(clamp(y / .5, 0., 1.), .55));
    c += vec3(.42, .10, .46) * exp(-y * 9.) * .34 + vec3(.05, .22, .42) * exp(-y * 22.) * .55;                        // resplandor del horizonte
    vec2 u = vec2(az / 3.6 + .5, el / 1.5); vec3 n = texture2D(tNebula, vec2(u.x, clamp(u.y, .002, .998))).rgb; n *= n;
    float dk = n.b; c += (vec3(.62, .10, .74) * n.r * 1.05 + vec3(.05, .24, .78) * n.g * 1.0) * (.35 + .65 * smoothstep(0., .25, y)) * .62;
    vec3 g = galaxy(d, 1.25); g *= mix(vec3(1.), vec3(1.05, .86, 1.12), .8); c += g; c *= 1. - dk * .55 * (1. - smoothstep(.0, .5, dot(g, vec3(.33))));
    if (stars > 0.) { vec2 s = vec2(az * cos(el), el); s = mat2(.8, .6, -.6, .8) * s; float a = starCell(s * 58., .20, .055) * 1.3 + starCell(s * 131. + 7., .24, .10) * .42 + starCell(s * 260. + 3., .22, .17) * .16; c += vec3(.80, .86, 1.) * a * stars * smoothstep(.0, .12, d.y); }
    return c;
  }
`;

/* ---------------------------------------------------------------- atardecer: luna enorme sobre la bruma del desierto */
export const LOW_SUN = new THREE.Vector3(-0.90, 0.235, 0.20).normalize();
export const DUSK = /* glsl */`
  uniform float uTime;
  const vec3 MD = vec3(-.0400, .2350, -.9712);
  vec3 duskSky(vec3 d, float detail){
    float y = max(d.y, 0.); vec3 S = vec3(${LOW_SUN.x.toFixed(4)}, ${LOW_SUN.y.toFixed(4)}, ${LOW_SUN.z.toFixed(4)}); float sd = dot(normalize(vec3(d.x, d.y * .6, d.z)), S) * .5 + .5;
    vec3 c = mix(vec3(1.35, .58, .25), vec3(.80, .38, .37), smoothstep(.0, .13, y)); c = mix(c, vec3(.30, .25, .43), smoothstep(.08, .32, y)); c = mix(c, vec3(.055, .105, .25), smoothstep(.22, .72, y));
    c *= .74 + .62 * sd * sd; c += vec3(1.5, .72, .28) * pow(max(sd, 0.), 14.) * .8;
    // luna: esfera de verdad, con mares y cráteres, comida por la bruma cerca del horizonte
    vec3 u = normalize(cross(vec3(0, 1, 0), MD)), v = cross(MD, u); u = -u; vec2 q = vec2(dot(d, u), dot(d, v)) / .215; float r = length(q), fr = step(0., dot(d, MD));
    if (fr > 0. && r < 1.02) { float z = sqrt(max(1. - r * r, 0.)); vec3 n = vec3(q, z); vec2 m = vec2(atan(q.x, z) * .32 + .2, asin(clamp(q.y, -1., 1.)) * .32); vec3 k = texture2D(tNoise, m).rgb, k2 = texture2D(tNoise, m * 2.7 + .3).rgb, k3 = texture2D(tNoise, m * 7.).rgb;
      // cráteres por relieve: la diferencia de altura hacia la luz ilumina un borde y oscurece el otro
      float mare = smoothstep(.40, .68, k.r * .72 + k2.r * .28), bp = 0.; for (int i = 0; i < 4; i++) { float f = float(i), sc = .55 + f * f * .75 + f * .5; vec2 cu = m * sc + f * .37, o = vec2(-.012, .003); float keep = smoothstep(.42, .60, textureLod(tNoise, cu * .37 + .2, 2.).g); float h0 = smoothstep(.0, .34, textureLod(tNoise, cu, 1.).b), h1 = smoothstep(.0, .34, textureLod(tNoise, cu + o, 1.).b); bp += (h1 - h0) * keep * (1.1 - f * .16); }
      bp += (texture2D(tNoise, m * 1.6 + vec2(-.006, .002)).r - texture2D(tNoise, m * 1.6).r) * 1.6; float lit = smoothstep(-.10, .80, dot(n, normalize(vec3(-.78, .18, .55))) - bp * .55);
      vec3 mc = mix(vec3(1.04, .91, .80), vec3(.56, .49, .51), mare) * (.80 + .22 * k3.g) * lit * (1. - bp * .5); float a = smoothstep(1.0, .985, r); c = mix(c + vec3(1., .72, .55) * .05, c * .90 + mc * .84, a * smoothstep(-.02, .16, y) * smoothstep(-.02, .22, lit)); }
    else if (fr > 0.) c += vec3(1., .72, .55) * exp(-(r - 1.) * 5.) * .05;
    // cirros peinados por el viento, encendidos por abajo
    if (d.y > .02) { vec2 p = d.xz / (d.y + .10); p = mat2(.94, .34, -.34, .94) * p; float w = texture2D(tNoise, p * .035).r, a = texture2D(tNoise, vec2(p.x * .030 + w * .12 + uTime * .0006, p.y * .15 + w * .18)).r * .6 + texture2D(tNoise, vec2(p.x * .08 + w * .2, p.y * .46)).g * .4;
      float m = smoothstep(.50, .84, a) * smoothstep(.34, .62, w + .1) * smoothstep(.03, .16, d.y) * smoothstep(1., .45, d.y); c = mix(c, mix(vec3(1.55, .72, .42), vec3(.95, .50, .52), smoothstep(.1, .5, y)) * (.7 + .6 * sd), m * .72); }
    if (detail > 0.) { vec2 s = vec2(atan(d.x, -d.z), d.y) * 70.; vec2 f = fract(s) - .5, h = hash2(floor(s)); c += vec3(.9, .92, 1.) * smoothstep(.055, 0., length(f - (h - .5) * .7)) * step(h.x, .16) * smoothstep(.34, .62, y) * h.y * (1. - step(r, 1.) * fr); }
    return c;
  }
`;

/* ---------------------------------------------------------------- mar: rayos de sol, arena con cáusticas, bancos de peces y una ballena que pasa */
export const SEA = /* glsl */`
  uniform float uTime;
  float cst(vec2 p){ float a = textureLod(tNoise, p * .23 + uTime * .016, 0.).b, b = textureLod(tNoise, p * .29 - uTime * .013 + .4, 0.).b; return pow(clamp(1. - abs(a - b) * 2.6, 0., 1.), 5.); }
  float fishS(vec2 p, float w){ p.y += sin(p.x * 7. - w) * .06 * (.3 - p.x); float b = length(p * vec2(1., 2.9)) - .36; float tx = -p.x - .30; float t = max(max(abs(p.y) - tx * .85, tx - .24), -tx); return min(b, t); }
  float ell(vec2 p, vec2 r){ return (length(p / r) - 1.) * min(r.x, r.y); }
  float whale(vec2 p){ p.y -= sin(p.x * .42 - uTime * .7) * .18 * smoothstep(1., -5., p.x); float b = min(ell(p - vec2(.8, 0.), vec2(2.7, .92)), ell(p - vec2(-1.6, .06), vec2(3.2, .46)));
    vec2 q = p - vec2(-4.6, .12); float tl = max(abs(q.y + abs(q.x + .25) * .0) - .06 - max(-q.x + .1, 0.) * .55, max(-q.x - .85, q.x - .15)); vec2 f = p - vec2(1.0, -.95); f = mat2(.86, .5, -.5, .86) * f; return min(min(b, tl), ell(f, vec2(.95, .20))); }
  vec3 seaWater(vec3 d){ float u = d.y * .5 + .5; vec3 c = mix(vec3(.004, .070, .130), vec3(.020, .300, .400), smoothstep(.32, .60, u)); return mix(c, vec3(.20, .78, .82), smoothstep(.56, .84, u)); }
  vec3 world(vec3 ro, vec3 rd){
    vec3 bg = seaWater(rd), c = bg;
    if (rd.y > .02) { float t = 5.2 / rd.y; vec2 p = rd.xz * t; float s = cst(p * .55) + cst(p * .22 + 3.) * .6; c += vec3(.62, 1., .95) * s * exp(-t * .075) * 1.5; }                       // la superficie, desde abajo
    if (rd.y < -.01) { float t = 2.1 / -rd.y; vec2 p = ro.xz + rd.xz * t; vec3 n = nz(p * .06), n2 = nz(p * .33); vec3 s = mix(vec3(.24, .42, .36), vec3(.50, .64, .50), n.r) * (.75 + .4 * n2.g); s = mix(s, vec3(.05, .16, .15), smoothstep(.56, .74, n.g * .7 + n2.r * .3)); s *= .55 + 1.6 * cst(p * .8); c = mix(bg, s * vec3(.55, .95, 1.), exp(-t * .085)); }
    float ra = 0.; for (int i = 0; i < 3; i++) { float f = float(i), a = (rd.x / (rd.y + 1.55)) * (5. + f * 3.7) + f * 9.; ra += pow(textureLod(tNoise, vec2(a * .055 + uTime * .006 * (1. + f), .3 + f * .21), 0.).r, 3.); } c += vec3(.36, .92, .88) * ra * .34 * smoothstep(-.45, .55, rd.y);
    { float t = 15. / max(-rd.z, .2); vec2 p = (ro.xy + rd.xy * t) - vec2(mod(uTime * .42 + 13., 34.) - 9., 4.3 + sin(uTime * .16) * .5); c = mix(c, bg * .40, smoothstep(.07, -.07, whale(p)) * .82); }
    for (int k = 2; k >= 0; k--) { float f = float(k), z = 4.2 + f * 3.0, t = z / max(-rd.z, .2); vec2 p = ro.xy + rd.xy * t; p.y -= 1.3 + f * .8 + sin(uTime * .25 + f * 2.) * .25; p.x = p.x * (k == 1 ? -1. : 1.) - uTime * (.42 + f * .16); vec2 g = p * (1.55 - f * .12), id = floor(g), q = fract(g) - .5, h = hash2(id + f * 31.);
      float in_ = smoothstep(1.35, .75, abs(p.y + sin(p.x * .4 + f) * .5)) * step(h.x, .60); if (in_ > .1) { q -= (h - .5) * .38; float m = smoothstep(.05, -.03, fishS(q / (.30 + .18 * h.y), uTime * 9. + h.x * 20.)); vec3 fc = mix(vec3(.05, .16, .22), vec3(.78, .36, .10), step(.5, h.y)) * (.45 + .8 * smoothstep(-.10, .10, q.y)); c = mix(c, mix(fc, bg, .28 + f * .22), m); } }
    vec2 mp = vec2(atan(rd.x, -rd.z), rd.y) * 34. + vec2(uTime * .05, -uTime * .09), mf = fract(mp) - .5, mh = hash2(floor(mp)); c += vec3(.6, 1., .95) * smoothstep(.10, 0., length(mf - (mh - .5) * .7)) * step(mh.x, .30) * .35;
    return c * 1.25;
  }
`;

/* el mar visto desde dentro: degradado de profundidad y la superficie brillando arriba */
export const DEEP = /* glsl */`
  uniform float uTime;
  vec3 deepSky(vec3 d){ float u = d.y * .5 + .5; vec3 c = mix(vec3(.003, .030, .070), vec3(.010, .150, .245), smoothstep(.30, .56, u)); c = mix(c, vec3(.055, .42, .52), smoothstep(.54, .78, u)); c = mix(c, vec3(.50, .98, .95), smoothstep(.80, 1., u));
    if (d.y > .05) { float t = 9. / d.y; vec2 p = d.xz * t; float a = texture2D(tNoise, p * .060 + uTime * .010).b, b = texture2D(tNoise, p * .075 - uTime * .009 + .4).b; float s = pow(clamp(1. - abs(a - b) * 2.4, 0., 1.), 4.); c += vec3(.55, 1., .95) * s * exp(-t * .075) * 1.5; }
    return c; }
`;
/* el desierto de la escena Dunas, resumido para verse a través de la puerta */
export const DESERT = DUSK + /* glsl */`
  float crest(float x, float s){ x = x + (textureLod(tNoise, vec2(x * .11, s), 0.).r - .5) * 1.4; float f = fract(x), a = f / .68, b = (1. - f) / .32; float m = min(a, b); return m * (.55 + .45 * m); }
  vec3 world(vec3 ro, vec3 rd){
    vec3 c = duskSky(rd, 0.); float az = atan(rd.x, -rd.z);
    for (int i = 0; i < 4; i++) { float f = float(i), k = 1.7 - f * .26, x = az * k + f * 2.37 + .15; float h = (.105 - f * .018) * (.35 + crest(x, .13 + f * .21)) - f * .048; if (rd.y < h) { float xs = x + (h - rd.y) * (2.6 + 1.6 * sin((h - rd.y) * 34. + f)), s0 = .13 + f * .21, sl = crest(xs + .012, s0) - crest(xs - .012, s0); float lit = mix(.62, smoothstep(-.012, .012, sl), smoothstep(.02, .42, crest(xs, s0))); vec2 g = vec2(az * 24. + rd.y * 60., rd.y * 210.); float r = .5 + .5 * sin(g.y + texture2D(tNoise, g * .013).r * 22.);
      vec3 s = mix(vec3(.36, .13, .085), vec3(1.10, .52, .23), lit * .85 + .15 * r); s *= .85 + .25 * texture2D(tNoise, vec2(az * 2., rd.y * 6.) + f).g; c = mix(s, vec3(1.02, .50, .30), (3. - f) * .20); } }
    if (rd.y < -.075) { float t = 1.3 / -rd.y; vec2 p = ro.xz + rd.xz * t; float ph = (p.x * .955 + p.y * .295) * 26. + (texture2D(tNoise, p * .05).r - .5) * 34.; float r = sin(ph) * .5 + .5; vec3 s = mix(vec3(.50, .20, .10), vec3(1.12, .55, .25), r * .6 + .4 * texture2D(tNoise, p * .3).g); c = mix(s, c, smoothstep(-.14, -.075, rd.y)); }
    return c;
  }
`;

const KINDS = { summer: [SUMMER, 'summerSky(d, 1.)'], night: [NIGHT, 'nightSky(d, 1.)'], dusk: [DUSK, 'duskSky(d, 1.)'], deep: [DEEP, 'deepSky(d)'] };

export function skyMesh(kind, uniforms) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; ${NOISE} ${KINDS[kind][0]}
      void main(){ vec3 d = normalize(vD); gl_FragColor = vec4(${KINDS[kind][1]}, 1.); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), m); mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.layers.enableAll();
  return mesh;
}

/* luz ambiente sacada del propio cielo */
export function envFrom(renderer, kind, uniforms, ground) {
  const s = new THREE.Scene(), sky = skyMesh(kind, uniforms); s.add(sky);
  const g = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: ground, side: THREE.DoubleSide })); g.rotation.x = -Math.PI / 2; g.position.y = -.6; s.add(g);
  const p = new THREE.PMREMGenerator(renderer), rt = p.fromScene(s, 0.02, .1, 50); p.dispose(); sky.geometry.dispose(); sky.material.dispose(); g.geometry.dispose(); g.material.dispose();
  return rt;
}
