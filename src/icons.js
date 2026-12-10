// Three icons in loose parts. The camera flies through them and then backs out, while all three
// come together at the same time.
// The parts come from blender/build_icons.py, which also says how far each one flies out.
import * as THREE from 'three'
import { glowTexture } from './film.js'
import { ICONS } from './products.js'

const FOV = 28
const SPREAD = 1.6 // how far the parts lie apart at the start
// Where the camera flies: [progress, its place, what it looks at]. A place is [along the row, across it,
// towards you]; -1 is the first icon, 1 the last. Before this it starts right against a cushion of the
// headset, which then fills the screen, and it ends in front of everything.
const FLIGHT = [
  [0, [1.3, 0.9, 1.5], [0.8, 0, -0.3]],
  [0.22, [0.85, 0.2, 1.9], [0.1, 0.1, -0.4]],
  [0.42, [0, 0.25, 1.9], [-0.75, 0, -0.4]],
  [0.58, [-0.65, 0.4, 3.6], [-0.4, 0.1, -0.1]],
  [1, [0, 0, null], [0, 0, 0]], // null: just far enough to see all three
]
const CUSHION = 'Headset_07' // the part that fills the screen at the start
const OPEN = 0.5 // from here on the parts come together
const CLOSED = 0.97
const WIDE = 44 // the lens inside the parts
const chance = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }
const clamp = (x) => Math.min(1, Math.max(0, x))
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
// Ends with a small overshoot, so a part clicks into place
const snap = (x) => { const t = clamp(x) - 1; return 1 + 2.2 * t ** 3 + 1.2 * t ** 2 }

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
  key.shadow.radius = 4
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
      parts.push({
        o,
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
    return { spot, holder, halo, glow, spots, parts, built: 0, amount: 0, pressed: 0, flash: 0, rest: icon === 'Headset' ? -0.4 : 0 }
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
  const corner = new THREE.Vector3()
  let time = 0
  let column = false
  let progress = calm ? 1 : 0
  let far = 10
  const tan = (degrees) => Math.tan((degrees * Math.PI) / 360)

  // ---- The flight: one smooth line through all the places ----
  const spline = (pick, s) => {
    let i = FLIGHT.findIndex((f) => f[0] >= s)
    i = Math.max(0, i - 1)
    const at = (k) => pick(FLIGHT[Math.min(FLIGHT.length - 1, Math.max(0, k))])
    const when = (k) => FLIGHT[Math.min(FLIGHT.length - 1, Math.max(0, k))][0]
    const slope = (k) => (k <= 0 || k >= FLIGHT.length - 1 ? 0 : (at(k + 1) - at(k - 1)) / (when(k + 1) - when(k - 1)))
    const size = when(i + 1) - when(i)
    const u = clamp((s - when(i)) / size)
    const v = u * u
    const w = v * u
    return (2 * w - 3 * v + 1) * at(i) + (w - 2 * v + u) * size * slope(i) + (3 * v - 2 * w) * at(i + 1) + (w - v) * size * slope(i + 1)
  }
  const aim = new THREE.Vector3()
  const put = (target, n, s) => {
    const [along, across, depth] = [0, 1, 2].map((k) => spline((f) => f[n][k] ?? far, s))
    return column ? target.set(across, 0.2 - along * 3.05, depth) : target.set(along * 2.95, across, depth)
  }
  const cushion = scene.getObjectByName(CUSHION)
  cushion.geometry.computeBoundingBox()
  const middle = cushion.geometry.boundingBox.getCenter(new THREE.Vector3())
  const thick = cushion.geometry.boundingBox.max.x - middle.x
  const there = new THREE.Vector3()
  // The icons stand next to each other, or below each other on a narrow screen. When the camera
  // has backed out they're small, so then they stand further apart.
  const line = () => icons.forEach(({ spot }, i) => {
    const apart = 1 + (column ? 0.25 : 0.5) * smooth((progress - OPEN) / (1 - OPEN))
    spot.position.set(column ? 0 : (i - 1) * 2.95 * apart, column ? (1 - i) * 3.05 * apart + 0.2 : 0.25, 0)
  })
  function fly(s) {
    put(camera.position, 1, s)
    put(aim, 2, s)
    // At first straight back from the cushion, and from there into the flight
    const away = smooth((s - 0.06) / 0.18)
    if (away < 1) {
      cushion.updateWorldMatrix(true, false)
      there.copy(middle)
      there.x += thick + 0.16 + 1.2 * (1 - (1 - clamp(s / 0.12)) ** 2)
      cushion.localToWorld(there)
      camera.position.lerp(there, 1 - away)
      aim.lerp(cushion.localToWorld(there.copy(middle)), 1 - away)
    }
    if (column) { // the whole column stands a little above the middle
      const end = smooth((s - 0.6) / 0.4)
      camera.position.y -= 0.2 * end
      aim.y -= 0.2 * end
    }
    camera.lookAt(aim)
    camera.fov = THREE.MathUtils.lerp(WIDE, FOV, smooth((s - 0.42) / 0.58))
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
      return !calm && this.progress > 0.985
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
      key.castShadow = on
    },
    resize(w, h) {
      // Next to each other, or below each other on a narrow screen
      camera.aspect = w / h
      column = camera.aspect < 0.8
      line()
      const wide = column ? 3.4 : 13
      const high = column ? 13.4 : 9.2
      far = Math.max(wide / (2 * tan(FOV) * camera.aspect), high / (2 * tan(FOV)))
      fly(this.progress)
    },
    update(dt) {
      if (!calm) time += dt
      const ease = 1 - Math.exp(-9 * dt)
      line()
      sparks.position.set(Math.sin(time * 0.13) * 0.4, ((time * 0.06) % 1) - 0.5, 0)
      icons.forEach((icon, i) => {
        // All three at exactly the same time
        const t = clamp((this.progress - OPEN) / (CLOSED - OPEN))
        if (t >= 1 && icon.built < 1) icon.flash = calm ? 0 : 1
        icon.built = t
        icon.amount += ((this.hover === i ? 1 : 0) - icon.amount) * ease
        icon.pressed *= Math.exp(-5 * dt)
        icon.flash *= Math.exp(-2.2 * dt)

        for (const { o, home, out, turn, order, phase } of icon.parts) {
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
        icon.holder.scale.setScalar(1 + a * 0.08 + icon.flash * 0.04)
        for (const s of icon.spots) s.material.opacity = 0.7 + Math.sin(time * 2.2 + i) * 0.25
        icon.halo.material.opacity = 0.25 + 0.45 * done + icon.flash * 0.6 + a * 0.25
        if (icon.glow) icon.glow.emissiveIntensity = 0.6 + 1.2 * done + Math.sin(time * 2.2 + i) * 0.6 * done + icon.flash * 5 + a * 1.2
      })
      fly(this.progress)
    },
  }
}
