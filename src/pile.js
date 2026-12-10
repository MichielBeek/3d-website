// The pile of machines at the end, which you can push around.
import * as THREE from 'three'
import { createMachines } from './machines.js'
import { createPhysics } from './physics.js'
import { showShadows } from './studio.js'

const STEP = 1 / 120 // the physics runs in small, steady steps
const GLIDE = 20 // how closely the picture follows the physics; lower is smoother

// Always the same "random" numbers, so the pile looks the same on every visit
function dice(seed) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

export function createPile(kinds, environment, { calm = false, seed = 11 } = {}) {
  const random = dice(seed)
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.6
  const key = new THREE.DirectionalLight('#ffffff', 2.3)
  key.position.set(-4, 7, 7)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -5.5, near: 1, far: 22 })
  key.shadow.normalBias = 0.03
  key.shadow.bias = -0.0025 // without this, surfaces cast tiny dots of shadow on themselves
  key.shadow.radius = 2
  // Red light from behind and below, which gives every edge a red glow
  const rim = new THREE.DirectionalLight('#ff0000', 2.4)
  rim.position.set(6, 1.5, -5)
  const low = new THREE.DirectionalLight('#ff0000', 0.8)
  low.position.set(-5, -6, 1)
  scene.add(key, rim, low)

  const machines = createMachines(kinds)
  scene.add(...machines.meshes)
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 80)

  const N = machines.items.length
  const bodies = machines.items.map(({ shape }, i) => {
    const y = 1 - (2 * (i + 0.5)) / N
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.39996
    const b = {
      shape,
      pos: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r * 0.8).multiplyScalar(8),
      rot: new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6)),
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(2),
    }
    Object.assign(b, { oldPos: b.pos.clone(), oldRot: b.rot.clone(), drawPos: b.pos.clone(), drawRot: b.rot.clone() })
    return b
  })
  const physics = createPhysics(bodies)

  const pointer = { x: 0, y: 0, active: false, fresh: true }
  const aim = new THREE.Vector3()
  const mouse = new THREE.Vector3()
  const before = new THREE.Vector3()
  const speed = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const p = new THREE.Vector3()
  const r = new THREE.Quaternion()
  let power = 0 // the mouse push fades in and out
  let W = 1
  let H = 1
  let home = 14
  let spare = 0

  function step() {
    for (const b of bodies) {
      b.oldPos.copy(b.pos)
      b.oldRot.copy(b.rot)
    }
    if (pointer.active) {
      ray.set(pointer.x, pointer.y, 0.5).unproject(camera).sub(camera.position).normalize()
      aim.copy(camera.position).addScaledVector(ray, -camera.position.z / ray.z)
      if (pointer.fresh) {
        mouse.copy(aim)
        pointer.fresh = false
      }
    }
    power += ((pointer.active ? 1 : 0) - power) * (1 - Math.exp(-8 * STEP))
    if (power > 0.01) {
      before.copy(mouse)
      mouse.lerp(aim, 1 - Math.exp(-13 * STEP))
      speed.subVectors(mouse, before).divideScalar(STEP).clampLength(0, 14).multiplyScalar(power)
      ray.subVectors(mouse, camera.position).normalize()
      physics.push(camera.position, ray, speed, STEP * power)
    }
    physics.step(STEP)
  }
  if (calm) for (let i = 0; i < 900; i++) step()

  return {
    scene,
    camera,
    pointer,
    bodies,
    physics,
    setShadows(on) {
      showShadows(key, on)
    },
    update(dt) {
      spare = Math.min(spare + dt, 0.05)
      for (; spare >= STEP; spare -= STEP) step()
      const between = spare / STEP
      const glide = calm ? 1 : 1 - Math.exp(-GLIDE * dt)

      bodies.forEach((b, i) => {
        p.lerpVectors(b.oldPos, b.pos, between)
        r.copy(b.oldRot).slerp(b.rot, between)
        b.drawPos.lerp(p, glide)
        b.drawRot.slerp(r, glide)
        machines.place(i, b.drawPos, b.drawRot)
      })
      machines.done()
      const wide = W > H
      camera.setViewOffset(W, H, wide ? -W * 0.13 : 0, wide ? 0 : H * 0.12, W, H)
      camera.updateMatrixWorld()
    },
    resize(w, h) {
      W = w
      H = h
      camera.aspect = w / h
      home = Math.max(14.5, 8 + 7.6 / camera.aspect)
      camera.position.z = home
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    },
  }
}
