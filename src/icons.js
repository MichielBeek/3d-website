// Three icons that float around in loose parts and come together as you scroll.
// The parts come from blender/build_icons.py, which also says how far each one flies out.
import * as THREE from 'three'
import { glowTexture } from './film.js'
import { ICONS } from './products.js'

const FOV = 28
const SPREAD = 1.35 // how far the parts lie apart at the start
const clamp = (x) => Math.min(1, Math.max(0, x))
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
// Ends with a small overshoot, so a part clicks into place
const snap = (x) => { const t = clamp(x) - 1; return 1 + 2.2 * t ** 3 + 1.2 * t ** 2 }

export function createIcons(gltf, environment, calm) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.75
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60)

  const key = new THREE.DirectionalLight('#ffffff', 2.2)
  key.position.set(-4, 6, 8)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 24 })
  key.shadow.normalBias = 0.02
  key.shadow.radius = 4
  const rim = new THREE.DirectionalLight('#ff0000', 2.6)
  rim.position.set(5, 3, -5)
  const low = new THREE.DirectionalLight('#ff0000', 0.7)
  low.position.set(-3, -6, 1)
  scene.add(key, rim, low)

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
    model.traverse((o) => {
      if (!o.isMesh) return
      o.castShadow = o.receiveShadow = true
      if (o.material.name === 'Glow') {
        glow ??= o.material.clone()
        o.material = glow
        o.castShadow = false
      }
      const n = parts.length
      parts.push({
        o,
        home: o.position.clone(),
        out: new THREE.Vector3(...o.userData.out).multiplyScalar(SPREAD),
        turn: new THREE.Vector3(...o.userData.turn),
        order: o.userData.order,
        phase: n * 2.4 + i,
      })
    })
    return { spot, holder, halo, glow, parts, built: 0, amount: 0, pressed: 0, flash: 0, rest: icon === 'Headset' ? -0.4 : 0 }
  })

  const box = new THREE.Vector3(1.18, 1.12, 0.3)
  const corner = new THREE.Vector3()
  let time = 0
  let column = false

  const project = (i, x, y, z, w, h) => {
    corner.set(x, y, z).add(icons[i].spot.position).project(camera)
    return { x: ((corner.x + 1) / 2) * w, y: ((1 - corner.y) / 2) * h }
  }

  return {
    scene,
    camera,
    progress: calm ? 1 : 0, // 0: everything loose, 1: all three together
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
      icons.forEach(({ spot }, i) => spot.position.set(column ? 0 : (i - 1) * 2.95, column ? (1 - i) * 3.05 + 0.2 : 0.25, 0))
      const tan = Math.tan((FOV * Math.PI) / 360)
      const wide = column ? 3.4 : 9.5
      const high = column ? 9.4 : 4.6
      camera.position.set(0, 0, Math.max(wide / (2 * tan * camera.aspect), high / (2 * tan)))
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    },
    update(dt) {
      if (!calm) time += dt
      const ease = 1 - Math.exp(-9 * dt)
      icons.forEach((icon, i) => {
        // One after the other, with a little overlap
        const t = clamp((this.progress - i * 0.27) / 0.46)
        if (t >= 1 && icon.built < 1) icon.flash = calm ? 0 : 1
        icon.built = t
        icon.amount += ((this.hover === i ? 1 : 0) - icon.amount) * ease
        icon.pressed *= Math.exp(-5 * dt)
        icon.flash *= Math.exp(-2.2 * dt)

        for (const { o, home, out, turn, order, phase } of icon.parts) {
          const k = t >= 1 ? 1 : snap((t - order * 0.55) / 0.5)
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
          (1 - done) * (-0.7 + Math.sin(time * 0.35 + i * 2) * 0.35) + icon.rest * done + done * (Math.sin(time * 0.6 + i * 1.4) * 0.12 + this.mouse * (0.14 + a * 0.22)),
          0,
        )
        icon.holder.position.set(0, done * Math.sin(time * 1.3 + i * 1.3) * 0.04, a * 0.3)
        icon.holder.scale.setScalar(1 + a * 0.08 + icon.flash * 0.04)
        icon.halo.material.opacity = 0.1 + 0.3 * done + icon.flash * 0.6 + a * 0.25
        if (icon.glow) icon.glow.emissiveIntensity = 1.4 + Math.sin(time * 2.2 + i) * 0.4 + icon.flash * 5 + a * 1.2
      })
    },
  }
}
