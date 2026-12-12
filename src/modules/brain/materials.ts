import * as THREE from 'three';

export interface TissueMaterial extends THREE.MeshPhysicalMaterial {
  userData: {
    rim: { value: THREE.Color };
    rimPower: { value: number };
    cut: { value: THREE.Color };
  };
}

/**
 * Physically based tissue material with:
 *  - a Fresnel rim glow (instrument-style highlight)
 *  - darkened, flat-tinted back faces so clipped sections read as cut tissue
 */
export function tissueMaterial(color: string, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}): TissueMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.55,
    metalness: 0.0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.5,
    sheen: 0.4,
    sheenColor: new THREE.Color('#9fe8ff'),
    sheenRoughness: 0.6,
    side: THREE.DoubleSide,
    ...opts,
  }) as TissueMaterial;
  m.userData.rim = { value: new THREE.Color('#2fd8ff').multiplyScalar(0.18) };
  m.userData.rimPower = { value: 2.6 };
  m.userData.cut = { value: new THREE.Color('#3a2733') };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = m.userData.rim;
    shader.uniforms.uRimPower = m.userData.rimPower;
    shader.uniforms.uCut = m.userData.cut;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;\nuniform float uRimPower;\nuniform vec3 uCut;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float rimF = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += uRim * pow(rimF, uRimPower);`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        if (!gl_FrontFacing) gl_FragColor.rgb = mix(gl_FragColor.rgb * 0.35, uCut, 0.55);`,
      );
  };
  return m;
}

/** Additive glowing tube with travelling pulses (illustrative signal flow). */
export function pulseMaterial(color: string, dir: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uDir: { value: dir },
      uIntensity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_vertex>
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <clipping_planes_pars_fragment>
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uDir;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        #include <clipping_planes_fragment>
        float s = vUv.x * 6.0 - uTime * 0.6 * uDir;
        float pulse = pow(1.0 - abs(fract(s) - 0.5) * 2.0, 10.0);
        float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float a = (0.28 + 1.6 * pulse) * (0.45 + 0.55 * rim) * uIntensity;
        gl_FragColor = vec4(uColor * (0.7 + 1.4 * pulse), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    clipping: true,
  });
}
