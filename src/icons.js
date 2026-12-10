// Three icons in loose parts. The camera flies through them and then backs out, while all three
// come together at the same time.
// The parts come from blender/build_icons.py, which also says how far each one flies out.
import * as THREE from 'three'
import { glowTexture } from './film.js'
import { ICONS } from './products.js'
import { showShadows } from './studio.js'

const FOV = 28
const SPREAD = 1.6 // how far the parts lie apart at the start
// Where the camera flies: [progress, its place, how far it has turned to the left, how far it looks up].
// 0 degrees is looking along the row to the right, 90 is looking straight at it. It goes on exactly as the
// film ends: flying to the right and turning left. After that it glides out until you see all three icons.
// A distance written as 'x%' is a part of the distance at the end.
const FLIGHT = {
  row: [
    [0, [-4.2, 0.1, 2.6], 37, -8],
    [0.12, [-2.6, 0, 3.4], 62, -4],
    [0.28, [-0.5, 0.2, 4.3], 82, -2],
    [0.45, [0.8, 0.3, '30%'], 93, -2],
    [1, [0, 0, '100%'], 90, 0],
  ],
  column: [ // narrow screens: the icons stand below each other
    [0, [-2.4, 2.6, 2], 37, -8],
    [0.12, [-1.5, 2, 2.1], 62, -6],
    [0.28, [-0.3, 0.8, 3], 82, -3],
    [0.45, [0.4, 0.1, '28%'], 92, -2],
    [1, [0, 0, '100%'], 90, 0],
  ],
}
// The speed at the cut, so you don't feel it
const START_SPEED = { x: 14, turn: 280 }
const CUSHION = 'Headset_07' // the part that fills the screen at the start, and then shoots away
const AWAY = 0.34 // by then it has reached its place between the other parts
const OPEN = 0.5 // from here on the parts come together
const CLOSED = 0.97
const WIDE = 44 // the lens inside the parts
const chance = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }
const clamp = (x) => Math.min(1, Math.max(0, x))
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
// Sets off gently, passes its place a little and settles, so a part clicks in without a jolt
const snap = (x) => { const t = clamp(x); return t ** 3 * (t * (6 * t - 15) + 10) + 7 * t ** 4 * (1 - t) ** 2 }

export function createIcons(gltf, environment, calm) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.6
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.03, 60)

  const key = new THREE.DirectionalLight('#ffffff', 2.3)
  key.position.set(-4, 6, 8)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 28 })
  key.shadow.normalBias = 0.02
  key.shadow.bias = -0.0025 // without this, surfaces cast tiny dots of shadow on themselves
  key.shadow.radius = 2
  const rim = new THREE.DirectionalLight('#ff0000', 3.2)
  rim.position.set(5, 3, -5)
  const low = new THREE.DirectionalLight('#ff0000', 1.3)
  low.position.set(-3, -6, 1)
  const torch = new THREE.PointLight('#ff0000', 5, 7) // travels along with the camera
  scene.add(key, rim, low, torch)

  const texture = glowTexture()
  const icons = ICONS.map(({ icon }, i) => {
    const model = gltf.scene.getObjectByName(`Icon_${icon}`)
    const spot = new THREE.Group() // its place on screen
    const holder = new THREE.Group() // turns and grows under the mouse
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
    halo.position.z = -0.9
    halo.scale.setScalar(5)
    model.position.set(0, 0, 0)
    holder.add(model)
    spot.add(halo, holder)
    scene.add(spot)
    let glow
    const parts = []
    const shine = [] // a red glow around every part that gives light, like in the film
    model.traverse((o) => {
      if (!o.isMesh) return
      o.castShadow = o.receiveShadow = true
      if (o.material.name === 'Glow') {
        glow ??= o.material.clone()
        o.material = glow
        o.castShadow = false
        o.geometry.computeBoundingSphere()
        const { center, radius } = o.geometry.boundingSphere
        if (radius < 0.5) shine.push([o, center, radius])
      }
      const n = parts.length
      o.geometry.computeBoundingBox()
      const mid = o.geometry.boundingBox.getCenter(new THREE.Vector3())
      const reach = o.geometry.boundingBox.getSize(new THREE.Vector3()).length() / 2
      parts.push({
        o,
        // While loose, every part spins around its own middle; big ones calmer than small ones
        mid,
        axis: new THREE.Vector3(chance(n * 5 + i * 31 + 1) - 0.5, chance(n * 7 + i * 17 + 2) - 0.5, chance(n * 11 + i * 13 + 3) - 0.5).normalize(),
        speed: (chance(n * 13 + i) < 0.5 ? -1 : 1) * (0.5 + chance(n * 19 + i) * 0.5) * Math.min(1.8, 0.9 / (0.25 + reach)),
        angle: 0,
        stop: null, // the whole turn where its spinning will end
        home: o.position.clone(),
        out: new THREE.Vector3(...o.userData.out).multiplyScalar(SPREAD).add(new THREE.Vector3(0, 0, (chance(n * 3 + i) - 0.45) * 1.5)),
        turn: new THREE.Vector3(...o.userData.turn),
        order: o.userData.order / 0.8, // 0: first, 1: last; the same for every icon
        phase: n * 2.4 + i,
      })
    })
    const spots = shine.map(([o, center, radius]) => {
      const s = new THREE.Sprite(halo.material.clone())
      s.position.copy(center)
      s.scale.setScalar(Math.max(0.5, radius * 3.4))
      o.add(s)
      return s
    })
    return { spot, holder, halo, glow, spots, parts, built: 0, amount: 0, pressed: 0, flash: 0, swell: 0, rest: icon === 'Headset' ? -0.4 : 0 }
  })

  // Red sparks, so the dark in between isn't empty
  const dust = new Float32Array(320 * 3)
  for (let i = 0; i < 320; i++) dust.set([(chance(i + 0.1) - 0.5) * 24, (chance(i + 0.2) - 0.5) * 11, (chance(i + 0.3) - 0.7) * 7], i * 3)
  const sparks = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dust, 3)),
    new THREE.PointsMaterial({ map: texture, size: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  )
  sparks.frustumCulled = false
  scene.add(sparks)

  const box = new THREE.Vector3(1.18, 1.12, 0.3)
  const turned = new THREE.Quaternion()
  const shift = new THREE.Vector3()
  const corner = new THREE.Vector3()
  let time = 0
  let column = false
  let lower = 0.08
  let progress = calm ? 1 : 0
  // What you see glides after the scroll position, so the steps of a mouse wheel melt together.
  // Not at the start: there the camera has to follow the film exactly.
  let glide = progress
  let shown = progress
  let far = 10
  const tan = (degrees) => Math.tan((degrees * Math.PI) / 360)

  // ---- The flight: one smooth line through all the places ----
  // "pick" takes one number out of a line of the flight, "first" is how fast that number changes at the start
  const spline = (pick, s, first = null) => {
    const keys = column ? FLIGHT.column : FLIGHT.row
    const end = keys.length - 1
    const i = Math.max(0, keys.findIndex((f) => f[0] >= s) - 1)
    const at = (k) => pick(keys[k])
    const when = (k) => keys[k][0]
    const step = (k) => (at(k + 1) - at(k)) / (when(k + 1) - when(k))
    const slope = (k) => {
      if (k === 0) return first ?? step(0)
      if (k === end) return 0
      // The smallest of both sides, so it never swings past a place
      const [a, b] = [step(k - 1), step(k)]
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
    }
    const size = when(i + 1) - when(i)
    const u = clamp((s - when(i)) / size)
    const v = u * u
    const w = v * u
    return (2 * w - 3 * v + 1) * at(i) + (w - 2 * v + u) * size * slope(i) + (3 * v - 2 * w) * at(i + 1) + (w - v) * size * slope(i + 1)
  }
  const distance = (z) => (typeof z === 'string' ? (parseFloat(z) / 100) * far : z)
  const pose = { position: new THREE.Vector3(), turn: 0, tilt: 0 }
  function look(s) {
    pose.position.set(spline((f) => f[1][0], s, START_SPEED.x), spline((f) => f[1][1], s), spline((f) => distance(f[1][2]), s))
    pose.turn = THREE.MathUtils.degToRad(spline((f) => f[2], s, START_SPEED.turn))
    pose.tilt = THREE.MathUtils.degToRad(spline((f) => f[3], s))
    return pose
  }
  const cushion = scene.getObjectByName(CUSHION)
  const cushionOwner = icons.find(({ parts }) => parts.some(({ o }) => o === cushion))
  cushion.geometry.computeBoundingBox()
  const middle = cushion.geometry.boundingBox.getCenter(new THREE.Vector3())
  const thick = cushion.geometry.boundingBox.max.x - middle.x
  const there = new THREE.Vector3()
  // The cushion starts right in front of the lens and flies ahead of the camera to its place
  function shoot(s) {
    if (calm || s >= AWAY) return
    const left = (1 - s / AWAY) ** 2
    const { position, turn, tilt } = look(0)
    there.set(Math.cos(turn) * Math.cos(tilt), Math.sin(tilt), -Math.sin(turn) * Math.cos(tilt)).multiplyScalar(thick + 0.2).add(position)
    cushionOwner.holder.updateWorldMatrix(true, false)
    cushion.parent.worldToLocal(there)
    cushion.rotation.set(cushion.rotation.x * (1 - left), THREE.MathUtils.lerp(cushion.rotation.y, turn - cushionOwner.holder.rotation.y, left), cushion.rotation.z * (1 - left))
    there.sub(corner.copy(middle).applyEuler(cushion.rotation))
    cushion.position.lerp(there, left)
  }
  // The icons stand next to each other, or below each other on a narrow screen. When the camera
  // has backed out they're small, so then they stand further apart.
  const line = () => icons.forEach(({ spot }, i) => {
    const apart = 1 + (column ? 0.25 : 0.5) * smooth((shown - OPEN) / (1 - OPEN))
    spot.position.set(column ? 0 : (i - 1) * 2.95 * apart, column ? (1 - i) * 3.05 * apart + 0.2 : 0.25, 0)
  })
  function fly(s) {
    const { position, turn, tilt } = look(s)
    camera.position.copy(position)
    camera.rotation.set(tilt, turn - Math.PI / 2, 0, 'YXZ')
    camera.fov = THREE.MathUtils.lerp(WIDE, FOV, smooth((s - 0.42) / 0.58))
    // At the end everything stands a little lower, to make room for the heading above
    const down = (column ? 0.05 : lower) * smooth((s - OPEN) / (1 - OPEN))
    camera.setViewOffset(1000 * camera.aspect, 1000, 0, -1000 * down, 1000 * camera.aspect, 1000)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    torch.position.copy(camera.position)
    torch.position.z -= 0.8
  }

  const project = (i, x, y, z, w, h) => {
    corner.set(x, y, z).add(icons[i].spot.position).project(camera)
    return { x: ((corner.x + 1) / 2) * w, y: ((1 - corner.y) / 2) * h }
  }

  return {
    scene,
    camera,
    get progress() { return progress }, // 0: everything loose, 1: all three together
    set progress(x) { progress = x },
    hover: -1,
    mouse: 0,
    get ready() {
      return !calm && shown > 0.985
    },
    press(i) {
      icons[i].pressed = 1
      icons[i].flash = 1
    },
    built: (i) => icons[i].built,
    // Where the name of an icon goes
    foot: (i, w, h) => project(i, 0, -1.3, 0, w, h),
    // The rectangle an icon covers on screen
    rect(i, w, h) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (let k = 0; k < 8; k++) {
        const p = project(i, k & 1 ? box.x : -box.x, k & 2 ? box.y : -box.y, k & 4 ? box.z : -box.z, w, h)
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x)
        y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y)
      }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    },
    setShadows(on) {
      showShadows(key, on)
    },
    resize(w, h, headroom = 0) {
      // Next to each other, or below each other on a narrow screen
      camera.aspect = w / h
      // The taller the heading is in the window, the lower the icons stand
      lower = THREE.MathUtils.clamp(headroom - 0.15, 0.08, 0.24)
      column = camera.aspect < 0.8
      line()
      const wide = column ? 3.4 : 13
      const high = column ? 15 : 9.2
      far = Math.max(wide / (2 * tan(FOV) * camera.aspect), high / (2 * tan(FOV)))
      fly(shown)
    },
    update(dt) {
      if (!calm) time += dt
      const ease = 1 - Math.exp(-9 * dt)
      glide += (progress - glide) * (1 - Math.exp(-6 * dt))
      shown = calm ? progress : THREE.MathUtils.lerp(progress, glide, smooth((progress - 0.15) / 0.25))
      line()
      sparks.position.set(Math.sin(time * 0.13) * 0.4, ((time * 0.06) % 1) - 0.5, 0)
      icons.forEach((icon, i) => {
        // All three at exactly the same time
        const t = clamp((shown - OPEN) / (CLOSED - OPEN) + 0.0005)
        if (t >= 1 && icon.built < 1) icon.flash = calm ? 0 : 1
        icon.built = t
        icon.amount += ((this.hover === i ? 1 : 0) - icon.amount) * ease
        icon.pressed *= Math.exp(-5 * dt)
        icon.flash *= Math.exp(-2.2 * dt)
        icon.swell += (icon.flash - icon.swell) * (1 - Math.exp(-10 * dt))

        for (const part of icon.parts) {
          const { o, home, out, turn, order, phase, mid, axis, speed } = part
          const k = t >= 1 ? 1 : snap((t - order * 0.4) / 0.58)
          const loose = 1 - k
          // A click makes the parts jump apart for a moment
          const apart = loose + icon.pressed * 0.28
          const drift = loose * 0.07
          o.position.set(
            home.x + out.x * apart + Math.sin(time * 0.7 + phase) * drift,
            home.y + out.y * apart + Math.sin(time * 0.9 + phase * 1.7) * drift,
            home.z + out.z * apart + Math.cos(time * 0.6 + phase) * drift,
          )
          const sway = loose * 0.25
          const spin = loose + icon.pressed * 0.1
          o.rotation.set(
            turn.x * spin + Math.sin(time * 0.5 + phase) * sway,
            turn.y * spin + Math.cos(time * 0.4 + phase) * sway,
            turn.z * spin,
          )
          // The cushion at the cut has to stay facing you
          if (o.name === CUSHION) continue
          // It keeps spinning while it comes in, slower and slower, and always the same way round
          // until it reaches a whole turn, which is its own stand again
          const full = Math.PI * 2
          const way = Math.sign(speed)
          const e = clamp(k)
          if (e === 0) part.stop = null
          else part.stop ??= way * Math.ceil((part.angle * way) / full + 0.15) * full
          if (!calm) part.angle += speed * dt * (1 - e)
          if (part.stop !== null && (part.angle - part.stop) * way > 0) part.angle = part.stop
          const angle = part.stop === null ? part.angle : THREE.MathUtils.lerp(part.angle, part.stop, e)
          // Turn around the middle of the part, not around the point it was built around
          shift.copy(mid).multiply(o.scale).applyQuaternion(o.quaternion)
          o.quaternion.multiply(turned.setFromAxisAngle(axis, angle))
          o.position.add(shift).sub(corner.copy(mid).multiply(o.scale).applyQuaternion(o.quaternion))
        }

        // Loose icons turn slowly; the finished ones float, and look at the mouse
        const done = smooth(t)
        const a = icon.amount
        icon.holder.rotation.set(
          Math.sin(time * 0.8 + i) * 0.03 * done,
          (1 - done) * (-0.3 + Math.sin(time * 0.35 + i * 2) * 0.2) + icon.rest * done + done * (Math.sin(time * 0.6 + i * 1.4) * 0.12 + this.mouse * (0.14 + a * 0.22)),
          0,
        )
        icon.holder.position.set(0, done * Math.sin(time * 1.3 + i * 1.3) * 0.04, a * 0.3)
        icon.holder.scale.setScalar(1 + a * 0.08 + icon.swell * 0.04)
        for (const s of icon.spots) s.material.opacity = 0.7 + Math.sin(time * 2.2 + i) * 0.25
        icon.halo.material.opacity = 0.25 + icon.flash * 0.5 + a * 0.35
        if (icon.glow) icon.glow.emissiveIntensity = 0.6 + 1.2 * done + Math.sin(time * 2.2 + i) * 0.6 * done + icon.flash * 5 + a * 1.2
      })
      fly(shown)
      shoot(shown)
    },
  }
}
