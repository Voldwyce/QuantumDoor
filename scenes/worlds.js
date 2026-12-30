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

export function skyMesh(kind, uniforms) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; ${NOISE} ${kind === 'summer' ? SUMMER : NIGHT}
      void main(){ vec3 d = normalize(vD); gl_FragColor = vec4(${kind === 'summer' ? 'summerSky(d, 1.)' : 'nightSky(d, 1.)'}, 1.); }`,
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
