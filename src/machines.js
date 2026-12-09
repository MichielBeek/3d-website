// How the machines in the two piles look, and which machines there are.
import * as THREE from 'three'
import { createShape } from './physics.js'

const SCALE = 1.5 // one metre in real life is this big in the scene; the same for every machine
const RED = '#ff0000'
const WHITE = '#f4f2f2'
const BLACK = '#17171a'

// Which machines lie in a pile, and the colour of their casing
const PILE = [
  ['QAHV', RED], ['ERST', WHITE], ['EHSE', BLACK], ['VL', RED], ['MSZ', WHITE], ['ERST', RED],
  ['EHSE', WHITE], ['VL', WHITE], ['MSZ', RED], ['QAHV', WHITE], ['ERST', BLACK], ['EHSE', RED],
  ['VL', BLACK], ['MSZ', BLACK], ['MSZ', WHITE], ['EHSE', WHITE], ['VL', RED], ['MSZ', RED],
]

// Reads the models once; both piles share them
export function prepareMachines(gltf) {
  const kinds = {}
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return
    const geometry = o.geometry.clone().scale(SCALE, SCALE, SCALE)
    // Vertex colours say what is what: red = casing, green = dark parts, blue = accents
    geometry.setAttribute('aKind', geometry.attributes.color)
    geometry.deleteAttribute('color')
    const list = o.userData.boxes
    const boxes = []
    for (let i = 0; i < list.length; i += 6) {
      const n = list.slice(i, i + 6).map((x) => x * SCALE)
      boxes.push({ c: new THREE.Vector3(n[0], n[1], n[2]), h: new THREE.Vector3(n[3], n[4], n[5]) })
    }
    kinds[o.name.replace('Pile_', '')] = { geometry, shape: createShape(boxes) }
  })
  return kinds
}

export function createMachines(kinds) {
  const material = new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.15 })
  const uniforms = { uDark: { value: 0.75 } }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aKind;\nvarying vec3 vKind;\nvarying float vDeep;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vKind = aKind;
        vDeep = length((modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKind;\nvarying float vDeep;\nuniform float uDark;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 casing = diffuseColor.rgb;
        bool black = max(casing.r, casing.g) < 0.05;
        bool red = casing.r > 0.5 && casing.g < 0.1;
        vec3 accent = red ? vec3(0.9) : vec3(0.9, 0.0, 0.0);
        vec3 dark = black ? vec3(0.75, 0.0, 0.0) : vec3(0.008);
        diffuseColor.rgb = casing * vKind.r + dark * vKind.g + accent * vKind.b;`)
      // Machines deep inside the pile get less light
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float ao = mix(1.0, smoothstep(0.2, 3.0, vDeep), uDark);
        reflectedLight.indirectDiffuse *= ao;
        reflectedLight.indirectSpecular *= ao;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= ao;
        #endif`)
  }
  const meshes = {}
  const color = new THREE.Color()
  const items = PILE.map(([kind, tint]) => {
    const slot = meshes[kind]?.count ?? 0
    if (!slot) {
      const total = PILE.filter(([k]) => k === kind).length
      const mesh = new THREE.InstancedMesh(kinds[kind].geometry, material, total)
      mesh.count = 0
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      meshes[kind] = mesh
    }
    const mesh = meshes[kind]
    mesh.count++
    mesh.setColorAt(slot, color.set(tint))
    return { mesh, slot, shape: kinds[kind].shape }
  })
  const m = new THREE.Matrix4()
  const one = new THREE.Vector3(1, 1, 1)
  return {
    items,
    meshes: Object.values(meshes),
    set dark(x) { uniforms.uDark.value = x },
    place(i, position, rotation) {
      const { mesh, slot } = items[i]
      mesh.setMatrixAt(slot, m.compose(position, rotation, one))
    },
    done() {
      for (const mesh of Object.values(meshes)) mesh.instanceMatrix.needsUpdate = true
    },
  }
}
