// The pile of knots. Each knot behaves like an invisible ball that is pulled to the middle.
import * as THREE from 'three'

const COLORS = ['#ff5033', '#fff1dc', '#04636b']
const MAX = 16
const RADIUS = 0.98 // size of the invisible ball
const PULL = 9 // how strongly knots return to the middle
const MOUSE_RADIUS = 0.55
const MOUSE_PUSH = 0.35

const random = (() => {
  let s = 11
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
})()

export function createCluster(geometry, environment, calm) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.45
  const key = new THREE.DirectionalLight('#ffffff', 2.8)
  key.position.set(-4, 6, 6)
  const rim = new THREE.DirectionalLight('#bfefff', 0.8)
  rim.position.set(5, 2, -5)
  scene.add(key, rim)

  const camera = new THREE.PerspectiveCamera(28, 1, 1, 60)
  const bodies = []
  const centers = Array.from({ length: MAX }, () => new THREE.Vector3(0, 0, 999))
  const uniforms = { uCenters: { value: centers } }

  for (let i = 0; i < MAX; i++) {
    const dir = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize()
    bodies.push({
      pos: dir.multiplyScalar(calm ? 3 : 7 + random() * 5),
      vel: new THREE.Vector3(),
      rot: new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6)),
      spin: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(calm ? 0 : 3),
    })
  }

  // Two batches: shiny knots and softer ones. Each batch is drawn in one go, which is fast.
  const batches = [0.14, 0.42].map((roughness) => {
    const material = new THREE.MeshStandardMaterial({ roughness })
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      // Knots darken where a neighbour is close: a cheap stand-in for real shadows
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec3 uCenters[${MAX}];\nvarying float vShade;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 wp = (instanceMatrix * vec4(position, 1.0)).xyz;
          vec3 wn = normalize(mat3(instanceMatrix) * normal);
          float occ = 0.0;
          for (int i = 0; i < ${MAX}; i++) {
            if (distance(uCenters[i], instanceMatrix[3].xyz) < 0.001) continue;
            vec3 d = uCenters[i] - wp;
            float l2 = max(dot(d, d), 0.2);
            occ += max(dot(wn, d) / sqrt(l2) + 0.25, 0.0) * 0.5 / l2;
          }
          vShade = 1.0 - min(occ * 0.75, 0.88);`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShade;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.directDiffuse *= vShade;
          reflectedLight.indirectDiffuse *= vShade;
          reflectedLight.directSpecular *= vShade;
          reflectedLight.indirectSpecular *= vShade;`)
    }
    const mesh = new THREE.InstancedMesh(geometry, material, MAX / 2)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  })
  bodies.forEach((b, i) => {
    b.mesh = batches[i % 2]
    b.slot = i >> 1
    b.mesh.setColorAt(b.slot, new THREE.Color(COLORS[i % 3]))
  })

  let count = MAX
  const pointer = { x: 0, y: 0, active: false, fresh: true }
  const mouse = new THREE.Vector3()
  const lastMouse = new THREE.Vector3()
  const mouseVel = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const q = new THREE.Quaternion()
  const m = new THREE.Matrix4()
  const one = new THREE.Vector3(1, 1, 1)

  function step(dt) {
    if (pointer.active) {
      ray.set(pointer.x, pointer.y, 0.5).unproject(camera).sub(camera.position).normalize()
      mouse.copy(camera.position).addScaledVector(ray, -camera.position.z / ray.z)
      if (pointer.fresh) lastMouse.copy(mouse)
      pointer.fresh = false
      mouseVel.subVectors(mouse, lastMouse).divideScalar(dt).clampLength(0, 40)
      lastMouse.copy(mouse)
    }

    for (let i = 0; i < count; i++) {
      const A = bodies[i]
      A.vel.addScaledVector(A.pos, -PULL * dt)
      if (!calm) A.vel.add(a.set(-A.pos.y, A.pos.x, 0).multiplyScalar(0.12 * dt * (i % 2 ? 1 : -1)))

      for (let j = i + 1; j < count; j++) {
        const B = bodies[j]
        const n = a.subVectors(A.pos, B.pos)
        const dist = n.length() || 0.001
        if (dist >= RADIUS * 2) continue
        n.divideScalar(dist)
        const push = (RADIUS * 2 - dist) * 0.5
        A.pos.addScaledVector(n, push * 0.6)
        B.pos.addScaledVector(n, -push * 0.6)
        const rel = b.subVectors(A.vel, B.vel)
        const into = rel.dot(n)
        // Grazing contact makes both knots spin
        const twist = b.clone().addScaledVector(n, -into).cross(n).multiplyScalar(2 * dt)
        A.spin.add(twist)
        B.spin.add(twist)
        if (into < 0) {
          A.vel.addScaledVector(n, -into * 0.65)
          B.vel.addScaledVector(n, into * 0.65)
        }
      }

      if (pointer.active) {
        // How far is this knot from the line between the visitor's eye and the mouse?
        a.subVectors(A.pos, camera.position)
        a.addScaledVector(ray, -a.dot(ray))
        const dist = a.length() || 0.001
        const overlap = RADIUS + MOUSE_RADIUS - dist
        if (overlap > 0) {
          a.divideScalar(dist)
          A.vel.addScaledVector(a, overlap * 60 * dt)
          A.vel.addScaledVector(mouseVel, MOUSE_PUSH * dt * 10 * Math.min(overlap, 1))
          b.crossVectors(a, mouseVel)
          A.spin.addScaledVector(b, -0.25 * dt * 10).add(b.set(a.y, -a.x, 0).multiplyScalar(overlap * 3 * dt))
        }
      }

      A.vel.multiplyScalar(Math.exp(-2.4 * dt)).clampLength(0, 18)
      A.spin.multiplyScalar(Math.exp(-0.9 * dt)).clampLength(0, 7)
      A.pos.addScaledVector(A.vel, dt)
      const speed = A.spin.length()
      if (speed > 1e-4) A.rot.premultiply(q.setFromAxisAngle(a.copy(A.spin).divideScalar(speed), speed * dt)).normalize()
    }
  }

  // Let the pile settle first when motion should stay low
  if (calm) for (let i = 0; i < 400; i++) step(1 / 60)

  let spare = 0
  return {
    scene,
    camera,
    pointer,
    get count() { return count },
    setCount(n) {
      count = n
      for (let i = n; i < MAX; i++) centers[i].set(0, 0, 999)
    },
    update(dt) {
      spare = Math.min(spare + dt, 0.05)
      for (; spare >= 1 / 60; spare -= 1 / 60) step(1 / 60)
      for (let i = 0; i < MAX; i++) {
        const A = bodies[i]
        if (i < count) {
          centers[i].copy(A.pos)
          m.compose(A.pos, A.rot, one)
        } else m.makeScale(0, 0, 0)
        A.mesh.setMatrixAt(A.slot, m)
      }
      for (const mesh of batches) mesh.instanceMatrix.needsUpdate = true
    },
    resize(w, h) {
      const aspect = w / h
      camera.aspect = aspect
      // Wide screens: pile sits right of the headline. Narrow screens: pile sits above it.
      const wide = aspect > 1
      camera.position.z = wide ? 14.5 : 17 / Math.max(aspect, 0.5) * 0.72
      camera.setViewOffset(w, h, wide ? -w * 0.13 : 0, wide ? 0 : h * 0.12, w, h)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    },
  }
}
