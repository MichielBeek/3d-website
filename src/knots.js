// How a small knot looks. Used by the pile on the opening screen and by the film at the end.
import * as THREE from 'three'

const COLORS = ['#ff5033', '#fff1dc', '#04636b']
export const MAX = 16

export function createKnots(geometry, envMap = null, envMapIntensity = 1) {
  const centers = Array.from({ length: MAX }, () => new THREE.Vector3(0, 0, 999))
  const uniforms = { uCenters: { value: centers } }
  const m = new THREE.Matrix4()
  const size = new THREE.Vector3()
  const color = new THREE.Color()

  // Half the knots are lacquered, half are satin. Each half is drawn in one go, which is fast.
  const finishes = [
    new THREE.MeshPhysicalMaterial({ envMap, envMapIntensity, roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.07 }),
    new THREE.MeshStandardMaterial({ envMap, envMapIntensity, roughness: 0.48 }),
  ]
  const batches = finishes.map((material) => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      // vAo: folds inside one knot (worked out in Blender). vNear: darkening by neighbouring knots.
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uCenters[${MAX}];
          attribute float _ao;
          varying float vAo;
          varying float vNear;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 wp = (instanceMatrix * vec4(position, 1.0)).xyz;
          vec3 wn = normalize(mat3(instanceMatrix) * normal);
          float occ = 0.0;
          for (int i = 0; i < ${MAX}; i++) {
            if (distance(uCenters[i], instanceMatrix[3].xyz) < 0.001) continue;
            vec3 d = uCenters[i] - wp;
            float l2 = max(dot(d, d), 0.35);
            occ += max(dot(wn, d) / sqrt(l2) + 0.2, 0.0) * 0.45 / l2;
          }
          vNear = 1.0 - min(occ * 0.5, 0.75);
          vAo = _ao;`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAo;\nvarying float vNear;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          float ao = vAo * vAo * vNear;
          reflectedLight.indirectDiffuse *= ao;
          reflectedLight.indirectSpecular *= ao;
          reflectedLight.directDiffuse *= mix(1.0, vAo, 0.5);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= ao;
          #endif`)
    }
    const mesh = new THREE.InstancedMesh(geometry, material, MAX / 2)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    return mesh
  })
  for (let i = 0; i < MAX; i++) batches[i % 2].setColorAt(i >> 1, color.set(COLORS[i % 3]))

  return {
    max: MAX,
    meshes: batches,
    place(i, position, rotation, scale = 1) {
      centers[i].copy(position)
      batches[i % 2].setMatrixAt(i >> 1, m.compose(position, rotation, size.setScalar(scale)))
    },
    hide(i) {
      centers[i].set(0, 0, 999)
      batches[i % 2].setMatrixAt(i >> 1, m.makeScale(0, 0, 0))
    },
    done() {
      for (const mesh of batches) mesh.instanceMatrix.needsUpdate = true
    },
  }
}
