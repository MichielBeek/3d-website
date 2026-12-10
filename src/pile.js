// The end: the logo is a magnet. The machines are pulled to it and circle around it, and you can
// push them around. They never come in front of or into the logo, and stay on screen.
import * as THREE from 'three'
import { createMachines } from './machines.js'
import { createPhysics } from './physics.js'
import { showShadows } from './studio.js'

const STEP = 1 / 120 // the physics runs in small, steady steps
const GLIDE = 20 // how closely the picture follows the physics; lower is smoother
const FOV = 28 // the same lens as the logo, so both line up
const ORBIT = 0.55 // how fast the machines circle the logo, in units per second
const MAGNET = 5 // how strongly each one is pulled to its place on the track
const AIR = 0.18 // space kept free around the logo

// Always the same "random" numbers, so the pile looks the same on every visit
function dice(seed) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

export function createPile(kinds, environment, logo, { calm = false, seed = 11 } = {}) {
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
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 80)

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
  const physics = createPhysics(bodies, 0)

  // Every machine has its own place on an oval track around the logo, and the places move along it.
  // Big machines get more room, so they don't run into each other.
  const room = bodies.map((b) => b.shape.reach + 0.15)
  const total = room.reduce((a, r) => a + 2 * r, 0)
  let used = 0
  bodies.forEach((b, i) => {
    b.place = (used + room[i]) / total // how far along the track, 0 to 1
    used += 2 * room[i]
    b.turning = b.spin.clone().multiplyScalar(0.5) // it keeps tumbling slowly
  })
  const track = Array.from({ length: 241 }, () => new THREE.Vector3()) // x, y and the length up to there
  function layTrack(a, b) {
    let long = 0
    track.forEach((point, i) => {
      const angle = (i / (track.length - 1)) * Math.PI * 2
      const c = Math.cos(angle)
      const s = Math.sin(angle)
      // A bit squarer than an oval, so there is room at the corners of the words
      point.x = a * Math.sign(c) * Math.abs(c) ** 0.8
      point.y = b * Math.sign(s) * Math.abs(s) ** 0.8
      if (i) long += Math.hypot(point.x - track[i - 1].x, point.y - track[i - 1].y)
      point.z = long
    })
  }
  const slot = new THREE.Vector3()
  function placeOn(part) {
    const long = track.at(-1).z
    const wanted = (((part % 1) + 1) % 1) * long
    let i = 1
    while (track[i].z < wanted) i++
    const from = track[i - 1]
    const to = track[i]
    const t = (wanted - from.z) / (to.z - from.z || 1)
    return slot.set(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, 0)
  }
  let time = 0

  const pointer = { x: 0, y: 0, active: false, fresh: true }
  const aim = new THREE.Vector3()
  const mouse = new THREE.Vector3()
  const before = new THREE.Vector3()
  const speed = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const p = new THREE.Vector3()
  const r = new THREE.Quaternion()
  let power = 0 // the mouse push fades in and out
  let spare = 0
  let size = 1 // how big the logo is, in the units of the machines
  let halfW = 6
  let halfH = 3.6
  let settled = false

  // Keeps one machine out of the logo and inside the screen. It looks at the machine the way you
  // see it, so something in front of or behind the logo counts as inside it too.
  const out = new THREE.Vector2()
  const wall = new THREE.Vector2()
  function keepFree(b) {
    const { points } = b.shape
    const { circle, box } = logo.shape
    let deepest = 0
    wall.set(0, 0)
    for (let k = 0; k < points.length; k += 3) {
      p.set(points[k], points[k + 1], points[k + 2]).applyQuaternion(b.rot).add(b.pos)
      const near = camera.position.z / Math.max(1, camera.position.z - p.z)
      const x = p.x * near
      const y = p.y * near
      // The edges of the screen
      const wx = Math.abs(x) - halfW
      const wy = Math.abs(y) - halfH
      if (wx > Math.abs(wall.x)) wall.x = -Math.sign(x) * wx
      if (wy > Math.abs(wall.y)) wall.y = -Math.sign(y) * wy
      // The emblem
      const cx = x - circle.x * size
      const cy = y - circle.y * size
      const d = Math.hypot(cx, cy) || 1e-4
      let depth = circle.r * size + AIR - d
      if (depth > deepest) {
        deepest = depth
        out.set(cx / d, cy / d)
      }
      // The words
      const bx = x - box.x * size
      const by = y - box.y * size
      const ix = box.hx * size + AIR - Math.abs(bx)
      const iy = box.hy * size + AIR - Math.abs(by)
      depth = Math.min(ix, iy)
      if (depth > deepest) {
        deepest = depth
        // Out through the nearest side, but never through the top: there is the emblem
        if (ix < iy || by > 0) out.set(Math.sign(bx) || 1, 0)
        else out.set(0, -1)
      }
    }
    b.pos.x += wall.x * 0.15
    b.pos.y += wall.y * 0.15
    if (wall.x * b.vel.x < 0) b.vel.x *= 0.9
    if (wall.y * b.vel.y < 0) b.vel.y *= 0.9
    if (!deepest) return
    b.pos.x += out.x * deepest * 0.3
    b.pos.y += out.y * deepest * 0.3
    const inward = b.vel.x * out.x + b.vel.y * out.y
    if (inward < 0) {
      b.vel.x -= out.x * inward
      b.vel.y -= out.y * inward
    }
  }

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
    time += STEP
    const gone = (time * ORBIT) / track.at(-1).z
    for (const b of bodies) {
      placeOn(b.place + gone)
      b.vel.x += (slot.x - b.pos.x) * MAGNET * STEP
      b.vel.y += (slot.y - b.pos.y) * MAGNET * STEP
      b.vel.z -= b.pos.z * MAGNET * STEP
      b.spin.addScaledVector(b.turning, 3 * STEP)
    }
    physics.step(STEP)
    for (const b of bodies) keepFree(b)
  }

  return {
    scene,
    camera,
    pointer,
    bodies,
    physics,
    // A click on the emblem blows the machines away; the magnet fetches them back
    blast() {
      for (const b of bodies) {
        const d = Math.hypot(b.pos.x, b.pos.y) || 1
        b.vel.x += (b.pos.x / d) * 7
        b.vel.y += (b.pos.y / d) * 5
        b.spin.x += (random() - 0.5) * 5
        b.spin.y += (random() - 0.5) * 5
      }
    },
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
    },
    resize(w, h) {
      camera.aspect = w / h
      const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
      // Far enough back to see at least this much, also on a narrow screen
      camera.position.z = Math.max(14.5, 9.6 / (2 * tan * camera.aspect))
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      const high = 2 * camera.position.z * tan
      const wide = high * camera.aspect
      halfW = wide / 2 - 0.15
      halfH = high / 2 - 0.1
      size = Math.min(((camera.aspect < 0.8 ? 0.62 : 0.36) * wide) / logo.shape.width, (0.48 * high) / logo.shape.height)
      logo.frame(w, h, camera.position.z / size)
      // The track runs between the logo and the edges of the screen
      layTrack(halfW - 1, Math.min(halfH - 0.8, Math.max(2.7, logo.shape.height * size * 1.1)))
      // At first they are further out, so each one flies straight in to its own place
      if (!settled) for (const b of bodies) {
        b.pos.copy(placeOn(b.place)).multiplyScalar(1.5)
        b.oldPos.copy(b.pos)
        b.drawPos.copy(b.pos)
        b.vel.set(0, 0, 0)
      }
      // Without motion there's one still picture, so settle everything first
      if (calm) for (let i = 0; i < (settled ? 120 : 900); i++) step()
      settled = true
    },
  }
}
