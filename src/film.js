// The film: five machines come apart and the camera flies through them, until a panel fills the screen.
// The machines move as in models/film.blend, and so does the camera, except on the curve below.
// "pose" is moved by scrolling, see main.js.
import * as THREE from 'three'
import { PRODUCTS } from './products.js'
import { showShadows } from './studio.js'

const FPS = 30
export const START = 47 // at this frame all machines stand still, closed
export const SEAM = 202.2 // at this frame a white panel fills the screen: here the film ends and the icons take over

// From the first frame, with all machines in view, the camera swings around to the left in one wide
// curve, and from the last frame on it flies between the machines as in Blender. These are the places in between.
const CURVE = { from: START, to: 172, places: [[-1.6, 1.55, 7.35], [-3.5, 1.6, 5.9], [-4.5, 1.25, 4.1], [-4.55, 0.7, 2.6], [-3.9, 0.32, 1.65]] }

const smooth = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// A soft round red glow, drawn on a tiny canvas
export function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  fade.addColorStop(0, 'rgba(255,30,20,0.55)')
  fade.addColorStop(0.35, 'rgba(255,0,0,0.18)')
  fade.addColorStop(1, 'rgba(255,0,0,0)')
  g.fillStyle = fade
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function createFilm(gltf, environment, calm) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.6
  scene.add(gltf.scene)

  const key = new THREE.DirectionalLight('#ffffff', 2.3)
  key.position.set(-5, 7, 8)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 26 })
  key.shadow.normalBias = 0.03
  key.shadow.bias = -0.0025 // without this, surfaces cast tiny dots of shadow on themselves
  key.shadow.radius = 2
  const rim = new THREE.DirectionalLight('#ff0000', 2.4)
  rim.position.set(6, 3, -5)
  const low = new THREE.DirectionalLight('#ff0000', 0.6)
  low.position.set(-4, -6, -1)
  const torch = new THREE.PointLight('#ff0000', 5, 6) // travels along with the camera
  scene.add(key, rim, low, torch)

  const spinners = []
  let glow
  const spots = []
  const texture = glowTexture()
  gltf.scene.traverse((o) => {
    if (o.name.startsWith('Spin') && !o.parent.name.startsWith('Spin')) spinners.push(o)
    if (!o.isMesh) return
    o.receiveShadow = true
    o.castShadow = !o.material.name.startsWith('Decal')
    if (o.material.name === 'Glow') {
      glow = o.material
      o.castShadow = false
      const size = new THREE.Sphere()
      o.geometry.computeBoundingSphere()
      size.copy(o.geometry.boundingSphere)
      if (size.radius > 0.1) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
        s.position.copy(size.center)
        s.scale.setScalar(size.radius * 3.4)
        spots.push([o, s])
      }
    }
  })
  for (const [o, s] of spots) o.add(s)

  // Red sparks floating around
  const dust = new Float32Array(180 * 3)
  for (let i = 0; i < 180; i++) {
    dust[i * 3] = (((i * 73) % 180) / 180 - 0.5) * 13
    dust[i * 3 + 1] = (((i * 47) % 180) / 180 - 0.5) * 5
    dust[i * 3 + 2] = (((i * 101) % 180) / 180 - 0.5) * 7
  }
  const sparks = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dust, 3)),
    new THREE.PointsMaterial({ map: texture, size: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  )
  scene.add(sparks)

  const mixer = new THREE.AnimationMixer(gltf.scene)
  mixer.clipAction(gltf.animations[0]).play()
  const last = gltf.animations[0].duration * FPS
  const camera = gltf.cameras[0]
  const fov = camera.fov
  const pose = { frame: 0 }
  let time = 0

  // ---- The curve of the camera ----
  // Where the camera is in Blender: its place, and which way it looks (in radians: to the left, and up)
  const inBlender = (frame) => {
    mixer.setTime(frame / FPS)
    const angle = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ')
    return { place: camera.position.clone(), ahead: camera.getWorldDirection(new THREE.Vector3()), turn: angle.y, tilt: angle.x }
  }
  const first = inBlender(CURVE.from)
  const end = inBlender(CURVE.to)
  // A few places past the end, so the curve runs straight into the rest of the flight
  const beyond = [8, 16].map((n) => inBlender(CURVE.to + n).place)
  const curve = new THREE.CatmullRomCurve3([first.place, ...CURVE.places.map((p) => new THREE.Vector3(...p)), end.place, ...beyond])
  const steps = curve.points.length - 1
  curve.arcLengthDivisions = steps * 100
  const lengths = curve.getLengths()
  const part = lengths[(steps - beyond.length) * 100] / curve.getLength() // how much of it we use
  // It starts standing still, and speeds up until it's as fast as the flight after it
  const pace = (inBlender(CURVE.to + 1).place.distanceTo(end.place) * (CURVE.to - CURVE.from)) / (part * curve.getLength())
  // At first it keeps looking at the same spot, the middle of the row. Later it turns into the flight.
  const middle = first.place.clone().addScaledVector(first.ahead, -first.place.z / first.ahead.z)
  const angle = new THREE.Euler(0, 0, 0, 'YXZ')
  function swing(frame) {
    if (frame <= CURVE.from || frame >= CURVE.to) return
    const t = (frame - CURVE.from) / (CURVE.to - CURVE.from)
    const gone = t * t * (3 - 2 * t) + pace * t * t * (t - 1)
    curve.getPointAt(gone * part, camera.position)
    camera.lookAt(middle)
    angle.setFromQuaternion(camera.quaternion)
    const turned = smooth(gone, 0.42, 1)
    angle.x = THREE.MathUtils.lerp(angle.x, end.tilt, turned)
    angle.y = THREE.MathUtils.lerp(angle.y, end.turn, turned)
    camera.quaternion.setFromEuler(angle)
  }

  // For the mouse: every machine gets its own holder, so it can move without disturbing the film
  mixer.setTime(START / FPS)
  gltf.scene.updateMatrixWorld(true)
  const machines = PRODUCTS.map(({ machine }) => {
    const root = gltf.scene.getObjectByName(`Machine_${machine}`)
    const box = new THREE.Box3()
    const b = new THREE.Box3()
    root.traverse((o) => {
      if (!o.isMesh) return
      o.geometry.computeBoundingBox()
      box.union(b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld))
    })
    box.applyMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert())
    const holder = new THREE.Group()
    holder.add(...root.children)
    root.add(holder)
    // For a click: every part gets a shell of its own, so it can jump outward without disturbing the film
    const centre = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3()).length()
    const shells = [...holder.children].map((part) => {
      const shell = new THREE.Group()
      holder.add(shell)
      shell.add(part)
      shell.updateWorldMatrix(true, false) // or the part is measured as if its machine stood in the middle
      const whole = new THREE.Box3().setFromObject(part)
      if (whole.isEmpty()) return { shell, out: new THREE.Vector3() }
      const out = root.worldToLocal(whole.getCenter(new THREE.Vector3())).sub(centre)
      out.addScaledVector(out.clone().normalize(), size * 0.07).multiplyScalar(0.55)
      return { shell, out }
    })
    return { root, holder, box, shells, amount: 0, pressed: 0, burst: 0 }
  })
  const corner = new THREE.Vector3()
  const toScreen = new THREE.Matrix4()
  let W = 1
  let H = 1
  let idle = 0

  // Tall, narrow screens need a wider view, most of all while the whole row stands still
  function fit() {
    const f = pose.frame
    const row = calm ? 0 : 1 - smooth(f, START + 3, 95)
    camera.aspect = W / H
    const closer = 1 - (camera.aspect < 0.8 ? 0.7 : 0.45) * smooth(f, SEAM - 3, SEAM) // so the panel really fills the screen
    // Low, wide windows have less room under the title, so there the row is smaller and lower
    const flat = THREE.MathUtils.clamp((camera.aspect - 1.8) / 0.8, 0, 1)
    const small = camera.aspect < 0.8 ? 1 : 1 + row * (0.05 + flat * 0.27)
    const zoomOut = Math.max(1, (1.25 + row * 0.5) / camera.aspect) * closer * small
    camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * zoomOut))
    // While the whole row stands still it sits lower, which leaves the top for the big title
    camera.setViewOffset(W, H, 0, -H * (camera.aspect < 0.8 ? 0.25 : 0.245 + flat * 0.04) * row, W, H)
  }

  return {
    scene,
    camera,
    pose,
    last,
    hover: -1, // which machine the mouse points at
    mouse: 0, // -1 (left of the screen) to 1 (right)
    get ready() {
      return !calm && pose.frame > START - 3 && pose.frame < START + 2
    },
    press(i) {
      machines[i].pressed = 1
    },
    // The rectangle a machine covers on screen
    rect(i, w, h) {
      const { root, box } = machines[i]
      camera.updateWorldMatrix(true, false)
      root.updateWorldMatrix(true, false)
      toScreen.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix).multiply(root.matrixWorld)
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (let k = 0; k < 8; k++) {
        corner.set(k & 1 ? box.min.x : box.max.x, k & 2 ? box.min.y : box.max.y, k & 4 ? box.min.z : box.max.z).applyMatrix4(toScreen)
        x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x)
        y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y)
      }
      const pad = 10
      return { x: ((x0 + 1) / 2) * w - pad, y: ((1 - y1) / 2) * h - pad, w: ((x1 - x0) / 2) * w + pad * 2, h: ((y1 - y0) / 2) * h + pad * 2 }
    },
    setShadows(on) {
      showShadows(key, on)
    },
    update(dt) {
      if (!calm) time += dt
      mixer.setTime(Math.min(pose.frame, last - 0.01) / FPS)
      swing(pose.frame)
      // The machine under the mouse grows and turns along with it; the others float a little
      const ease = 1 - Math.exp(-9 * dt)
      idle += ((this.ready ? 1 : 0) - idle) * (1 - Math.exp(-5 * dt))
      machines.forEach((m, i) => {
        m.amount += ((this.hover === i ? 1 : 0) - m.amount) * ease
        m.pressed *= Math.exp(-5 * dt)
        // A click makes the parts jump apart for a moment, like the icons do
        m.burst += (m.pressed - m.burst) * (1 - Math.exp(-18 * dt))
        for (const { shell, out } of m.shells) shell.position.copy(out).multiplyScalar(m.burst)
        const a = m.amount
        m.holder.scale.setScalar(1 + a * 0.1)
        m.holder.rotation.y = a * (Math.sin(time * 1.6) * 0.12 + this.mouse * 0.1)
        m.holder.position.set(0, idle * Math.sin(time * 1.5 + i * 1.3) * 0.02, a * 0.15)
      })
      fit()
      // Fans turn, pipes pulse and sparks drift, also when you don't scroll
      for (const s of spinners) s.rotation.y = time * 2.4
      if (glow) glow.emissiveIntensity = 1.8 + Math.sin(time * 2.2) * 0.6
      for (const [, s] of spots) s.material.opacity = 0.75 + Math.sin(time * 2.2) * 0.25
      sparks.position.set(Math.sin(time * 0.13) * 0.4, ((time * 0.06) % 1) - 0.5, 0)
      camera.getWorldPosition(torch.position)
      torch.position.z -= 1
    },
    resize(w, h) {
      W = w
      H = h
      fit()
    },
  }
}
