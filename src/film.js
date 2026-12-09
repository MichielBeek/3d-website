// The film: five machines come apart, the camera flies through them, and they close again.
// All movement comes from models/film.blend. "pose" is moved by scrolling, see main.js.
import * as THREE from 'three'

const FPS = 30

// A soft round red glow, drawn on a tiny canvas
function glowTexture() {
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
  scene.environmentIntensity = 0.45
  scene.add(gltf.scene)

  const key = new THREE.DirectionalLight('#ffffff', 2)
  key.position.set(-5, 7, 8)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 26 })
  key.shadow.normalBias = 0.03
  key.shadow.radius = 4
  const rim = new THREE.DirectionalLight('#ff0000', 5)
  rim.position.set(6, 3, -5)
  const low = new THREE.DirectionalLight('#ff0000', 1)
  low.position.set(-4, -6, -1)
  const torch = new THREE.PointLight('#ff0000', 10, 6) // travels along with the camera
  scene.add(key, rim, low, torch)

  const spinners = []
  let glow
  const spots = []
  const texture = glowTexture()
  gltf.scene.traverse((o) => {
    if (o.name.startsWith('Spin') && !o.parent.name.startsWith('Spin')) spinners.push(o)
    if (!o.isMesh) return
    o.castShadow = o.receiveShadow = true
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

  return {
    scene,
    camera,
    pose,
    last,
    setShadows(on) {
      key.castShadow = on
    },
    update(dt) {
      if (!calm) time += dt
      mixer.setTime(Math.min(pose.frame, last - 0.01) / FPS)
      // Fans turn, pipes pulse and sparks drift, also when you don't scroll
      for (const s of spinners) s.rotation.y = time * 2.4
      if (glow) glow.emissiveIntensity = 1.8 + Math.sin(time * 2.2) * 0.6
      for (const [, s] of spots) s.material.opacity = 0.75 + Math.sin(time * 2.2) * 0.25
      sparks.position.set(Math.sin(time * 0.13) * 0.4, ((time * 0.06) % 1) - 0.5, 0)
      camera.getWorldPosition(torch.position)
      torch.position.z -= 1
    },
    resize(w, h) {
      camera.aspect = w / h
      // Tall, narrow screens need a wider view
      const zoomOut = Math.max(1, 1.25 / camera.aspect)
      camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * zoomOut))
      camera.updateProjectionMatrix()
    },
  }
}
