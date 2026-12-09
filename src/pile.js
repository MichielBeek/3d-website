// A pile of machines. It's used twice: on the opening screen, where the camera dives through it,
// and at the end, where you can push it around.
import * as THREE from 'three'
import { createMachines } from './machines.js'
import { createPhysics } from './physics.js'

const STEP = 1 / 120 // the physics runs in small, steady steps
const TUNNEL = 26 // how deep the camera dives
const SPREAD = 0.9 // how far the pile opens up sideways during the dive
const HOLE = 1.3 // the opening the camera flies through
const STRETCH = 10 // how far it stretches in depth
const GLIDE = 20 // how closely the picture follows the physics; lower is smoother

// Always the same "random" numbers, so the pile looks the same on every visit
function dice(seed) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

const smooth = (x) => {
  const c = Math.min(1, Math.max(0, x))
  return c * c * (3 - 2 * c)
}

export function createPile(kinds, environment, { calm = false, seed = 11 } = {}) {
  const random = dice(seed)
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.45
  const key = new THREE.DirectionalLight('#ffffff', 2)
  key.position.set(-4, 7, 7)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -5.5, near: 1, far: 22 })
  key.shadow.normalBias = 0.03
  key.shadow.radius = 5
  // Red light from behind and below, which gives every edge a red glow
  const rim = new THREE.DirectionalLight('#ff0000', 5)
  rim.position.set(6, 1.5, -5)
  const low = new THREE.DirectionalLight('#ff0000', 0.8)
  low.position.set(-5, -6, 1)
  scene.add(key, rim, low)

  const machines = createMachines(kinds)
  const tilt = new THREE.Group()
  tilt.add(...machines.meshes)
  scene.add(tilt)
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
      // For the dive: which way it tumbles
      axis: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(),
    }
    Object.assign(b, { oldPos: b.pos.clone(), oldRot: b.rot.clone(), drawPos: b.pos.clone(), drawRot: b.rot.clone(), showPos: b.pos.clone(), showRot: b.rot.clone() })
    return b
  })
  const physics = createPhysics(bodies)

  const pointer = { x: 0, y: 0, active: false, fresh: true }
  const look = { x: 0, y: 0 }
  const aim = new THREE.Vector3()
  const mouse = new THREE.Vector3()
  const before = new THREE.Vector3()
  const speed = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const p = new THREE.Vector3()
  const r = new THREE.Quaternion()
  const turn = new THREE.Quaternion()
  let power = 0 // the mouse push fades in and out
  let W = 1
  let H = 1
  let home = 14
  let spare = 0
  let sway = 0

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
    look,
    bodies,
    physics,
    dive: 0, // from 0 (looking at the pile) to 1 (flown right through it)
    setShadows(on) {
      key.castShadow = on
    },
    update(dt) {
      spare = Math.min(spare + dt, 0.05)
      for (; spare >= STEP; spare -= STEP) step()
      const between = spare / STEP
      const glide = calm ? 1 : 1 - Math.exp(-GLIDE * dt)

      // The dive: machines drift out of the way while the camera flies in between them
      const d = this.dive
      const open = smooth(d / 0.5)
      bodies.forEach((b, i) => {
        p.lerpVectors(b.oldPos, b.pos, between)
        r.copy(b.oldRot).slerp(b.rot, between)
        b.drawPos.lerp(p, glide)
        b.drawRot.slerp(r, glide)
        p.copy(b.drawPos)
        r.copy(b.drawRot)
        if (d > 0) {
          const side = Math.hypot(p.x, p.y)
          const angle = side > 0.15 ? Math.atan2(p.y, p.x) : i * 2.4
          // The whole pile stretches: outwards, and a lot in depth. Every distance only grows,
          // so machines never pass through each other.
          const wide = side * (1 + open * SPREAD) + open * HOLE
          p.set(Math.cos(angle) * wide, Math.sin(angle) * wide, p.z * (1 + open * STRETCH) - open * 12)
          // They start to tumble once there's room for it
          r.premultiply(turn.setFromAxisAngle(b.axis, smooth((d - 0.3) / 0.7) * 2.2))
        }
        b.showPos.copy(p)
        b.showRot.copy(r)
        machines.place(i, p, r)
      })
      machines.done()
      machines.dark = 0.75 * (1 - open)
      camera.position.z = home - d * (0.6 + 0.4 * d) * (home + TUNNEL - 5)
      const wide = W > H
      const calmView = 1 - smooth(d / 0.5)
      camera.setViewOffset(W, H, wide ? -W * 0.13 * calmView : 0, wide ? 0 : H * 0.12 * calmView, W, H)
      camera.updateMatrixWorld()
      if (look.on && !calm) {
        sway += dt
        const ease = 1 - Math.exp(-3 * dt)
        tilt.rotation.y += ((Math.sin(sway * 0.35) * 0.22 + look.x * 0.2) * calmView - tilt.rotation.y) * ease
        tilt.rotation.x += ((Math.sin(sway * 0.27) * 0.08 - look.y * 0.12) * calmView - tilt.rotation.x) * ease
      }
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
