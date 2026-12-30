import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { HIGH } from './engine.js';

/* Lámina de agua con reflejo plano real. `body` recibe el reflejo ya deformado por las ondas y decide el color. */
export function makeWater({ x0, z0, size, uniforms, pars, body, transparent = false, distort = 0.05 }) {
  const w = new Reflector(new THREE.PlaneGeometry(size, size), {
    textureWidth: 512, textureHeight: 512, clipBias: 0.002, multisample: HIGH ? 4 : 0,
    shader: {
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: `uniform mat4 textureMatrix; varying vec4 vR; varying vec3 vW;
        void main(){ vR = textureMatrix * vec4(position, 1.); vec4 q = modelMatrix * vec4(position, 1.); vW = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }`,
      fragmentShader: `uniform sampler2D tDiffuse; varying vec4 vR; varying vec3 vW; uniform float uKickT; uniform vec3 uDoor;
        ${pars}
        void main(){
          vec2 p = vW.xz; float dist = length(cameraPosition - vW); vec3 V = (cameraPosition - vW) / dist;
          // ondas: dos ruidos que se cruzan, más los anillos que nacen en la puerta
          vec2 a = texture2D(tNoise, p * .16 + uTime * vec2(.006, .004)).rg - .5, b = texture2D(tNoise, p.yx * .43 - uTime * vec2(.011, .007)).gr - .5, c = texture2D(tNoise, p * 1.3 + uTime * vec2(-.015, .019)).rg - .5;
          vec2 n = (a * .9 + b * .6 + c * .22 / (1. + dist * .12)) * .085;
          vec2 q = p - uDoor.xz; float d = length(q), age = uTime - uKickT; vec2 dir = q / max(d, 1e-3);
          float ring = sin(d * 15. - uTime * 2.) * exp(-d * .9) * .014, fr = age * 1.9;
          ring += sin((d - fr) * 11.) * exp(-abs(d - fr) * 1.7) * exp(-age * .5) * step(0., age) * .11;
          n += dir * ring;
          vec3 N = normalize(vec3(n.x, 1., n.y));
          vec4 r = vR; r.xy += vec2(n.x, n.y * 2.2) * ${distort.toFixed(3)} * 12. * min(r.w, 6.) / 6. * vec2(1., 1.);
          vec3 refl = min(texture2DProj(tDiffuse, r).rgb, 30.);
          vec4 o = vec4(refl, 1.);
          { ${body} }
          gl_FragColor = o; }`,
    },
  });
  Object.assign(w.material.uniforms, uniforms);
  w.material.transparent = transparent; w.material.depthWrite = true; w.material.uniformsNeedUpdate = true;
  w.rotation.x = -Math.PI / 2; w.position.set(x0 + size / 2, 0, z0 + size / 2);
  return { mesh: w, setSize(W, H) { const k = HIGH ? .75 : .5; w.getRenderTarget().setSize(Math.max(64, W * k | 0), Math.max(64, H * k | 0)); } };
}
