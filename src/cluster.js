// The pile of knots on the opening screen.
import * as THREE from 'three'
import { createCollider, fillWithBalls } from './collider.js'

const COLORS = ['#ff5033', '#fff1dc', '#04636b']
const MAX = 16
const PULL = 5 // how strongly knots return to the middle
const MOUSE_RADIUS = 0.5
const MOUSE_PUSH = 160
const GLIDE = 24 // how closely the picture follows the physics; lower is smoother
const STEP = 1 / 90 // the physics runs in small, steady steps

const random = (() => {
  let s = 11
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
})()

export function createCluster(geometry, environment, calm) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 1.25
  const key = new THREE.DirectionalLight('#fff3e4', 3)
  key.position.set(-4, 7, 7)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -5.5, near: 1, far: 22 })
  key.shadow.normalBias = 0.03
  key.shadow.radius = 5
  scene.add(key)

  const camera = new THREE.PerspectiveCamera(28, 1, 1, 60)
  const bodies = []
  const centers = Array.from({ length: MAX }, () => new THREE.Vector3(0, 0, 999))
  const uniforms = { uCenters: { value: centers } }

  for (let i = 0; i < MAX; i++) {
    // Start spread out on a big sphere, so no two knots begin inside each other
    const y = 1 - (2 * (i + 0.5)) / MAX
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.39996
    bodies.push({
      drawPos: new THREE.Vector3(),
      drawRot: new THREE.Quaternion(),
      drawMid: new THREE.Vector3(),
      midRot: new THREE.Quaternion(),
      pos: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r * 0.8).multiplyScalar(6.5),
      vel: new THREE.Vector3(),
      rot: new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6)),
      spin: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(calm ? 0 : 3),
    })
  }

  // Half the knots are lacquered, half are satin. Each half is drawn in one go, which is fast.
  const finishes = [
    new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.07 }),
    new THREE.MeshStandardMaterial({ roughness: 0.48 }),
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
    scene.add(mesh)
    return mesh
  })
  bodies.forEach((b, i) => {
    b.mesh = batches[i % 2]
    b.slot = i >> 1
    b.mesh.setColorAt(b.slot, new THREE.Color(COLORS[i % 3]))
  })

  const collider = createCollider(fillWithBalls(geometry), bodies)
  let count = MAX
  let worst = 0
  const pointer = { x: 0, y: 0, active: false, fresh: true }
  const mouse = new THREE.Vector3()
  const lastMouse = new THREE.Vector3()
  const mouseVel = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const a = new THREE.Vector3()
  const q = new THREE.Quaternion()
  const m = new THREE.Matrix4()
  const one = new THREE.Vector3(1, 1, 1)

  function step(dt) {
    for (let i = 0; i < count; i++) {
      const A = bodies[i]
      A.vel.addScaledVector(A.pos, -PULL * dt)
      if (!calm) A.vel.add(a.set(-A.pos.y, A.pos.x, 0).multiplyScalar(0.25 * dt * (i % 2 ? 1 : -1)))
    }
    if (pointer.active) {
      ray.set(pointer.x, pointer.y, 0.5).unproject(camera).sub(camera.position).normalize()
      mouse.copy(camera.position).addScaledVector(ray, -camera.position.z / ray.z)
      if (pointer.fresh) lastMouse.copy(mouse)
      // Mouse positions arrive in little jumps, so glide towards them
      mouse.lerpVectors(lastMouse, mouse, 1 - Math.exp(-22 * dt))
      ray.subVectors(mouse, camera.position).normalize()
      pointer.fresh = false
      mouseVel.subVectors(mouse, lastMouse).divideScalar(dt).clampLength(0, 30)
      lastMouse.copy(mouse)
      collider.poke(count, camera.position, ray, MOUSE_RADIUS, MOUSE_PUSH, mouseVel, dt)
    }
    for (let i = 0; i < count; i++) {
      const A = bodies[i]
      A.vel.multiplyScalar(Math.exp(-2.4 * dt)).clampLength(0, 6)
      A.spin.multiplyScalar(Math.exp(-2.2 * dt)).clampLength(0, 4)
      A.pos.addScaledVector(A.vel, dt)
      const speed = A.spin.length()
      if (speed > 1e-4) A.rot.premultiply(q.setFromAxisAngle(a.copy(A.spin).divideScalar(speed), speed * dt)).normalize()
    }
    worst = collider.solve(count)
  }

  // Let the pile settle first when motion should stay low
  if (calm) for (let i = 0; i < 240; i++) step(1 / 60)

  for (const b of bodies) {
    b.drawPos.copy(b.pos)
    b.drawRot.copy(b.rot)
    b.drawMid.copy(b.pos)
    b.midRot.copy(b.rot)
  }

  let spare = 0
  return {
    scene,
    camera,
    pointer,
    bodies,
    ballCount: collider.ballCount,
    get count() { return count },
    get worst() { return worst },
    setCount(n) {
      count = n
      for (let i = n; i < MAX; i++) centers[i].set(0, 0, 999)
    },
    setShadows(on) {
      key.castShadow = on
    },
    update(dt) {
      spare = Math.min(spare + dt, 0.05)
      for (; spare >= STEP; spare -= STEP) step(STEP)
      // What you see glides after the physics, which hides its small steps and shocks
      const glide = 1 - Math.exp(-GLIDE * dt)
      for (let i = 0; i < MAX; i++) {
        const A = bodies[i]
        A.drawMid.lerp(A.pos, glide)
        A.drawPos.lerp(A.drawMid, glide)
        A.midRot.slerp(A.rot, glide)
        A.drawRot.slerp(A.midRot, glide)
        if (i < count) {
          centers[i].copy(A.drawPos)
          m.compose(A.drawPos, A.drawRot, one)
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
      camera.position.z = wide ? 14.5 : (17 / Math.max(aspect, 0.5)) * 0.72
      camera.setViewOffset(w, h, wide ? -w * 0.13 : 0, wide ? 0 : h * 0.12, w, h)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    },
  }
}
