// The film at the end: a band ties itself into a knot, the camera flies through it,
// and a shower of small knots gathers into a pile.
// All movement comes from finale.blend. "pose" is moved by scrolling, see main.js.
import * as THREE from 'three'
import { createKnots } from './knots.js'

const FPS = 30
const SHOWER = 208 // the frame where the small knots appear, same as in build_finale.py
const PILE = -16 // how far back the pile gathers

export function createFinale(gltf, smallKnot, environment, studio) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.5
  scene.add(gltf.scene)

  const key = new THREE.DirectionalLight('#ffffff', 2)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 22 })
  key.shadow.normalBias = 0.03
  key.shadow.radius = 5
  scene.add(key, key.target)

  const bands = []
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return
    o.frustumCulled = false
    o.castShadow = o.receiveShadow = true
    o.material.side = THREE.FrontSide
    bands.push(o)
  })

  const knots = createKnots(smallKnot, studio, 1.25)
  scene.add(...knots.meshes)
  const paths = Array.from({ length: knots.max }, (_, i) => gltf.scene.getObjectByName(`Knot${String(i + 1).padStart(2, '0')}`))

  const mixer = new THREE.AnimationMixer(gltf.scene)
  mixer.clipAction(gltf.animations[0]).play()
  const last = gltf.animations[0].duration * FPS

  const camera = gltf.cameras[0]
  const fov = camera.fov
  const pose = { frame: 0, shift: 0 } // shift: how far the picture moves right, as a share of the width
  let W = 1
  let H = 1

  return {
    scene,
    camera,
    pose,
    last,
    setShadows(on) {
      key.castShadow = on
    },
    update() {
      const { frame } = pose
      // Stop a hair before the end, where the film would jump back to the start
      mixer.setTime(Math.min(frame, last - 0.01) / FPS)
      const shower = frame >= SHOWER
      for (const band of bands) band.visible = frame < SHOWER + 10
      for (const mesh of knots.meshes) mesh.visible = shower
      if (shower) {
        // They grow in quickly, so none pops up at the edge of the screen
        const grow = THREE.MathUtils.smoothstep(frame, SHOWER, SHOWER + 10)
        paths.forEach((p, i) => knots.place(i, p.position, p.quaternion, grow))
        knots.done()
      }
      const z = shower ? PILE : 0
      key.intensity = shower ? 3 : 2
      key.position.set(-4, 7, 7 + z)
      key.target.position.set(0, 0, z)

      const wide = W > H
      camera.setViewOffset(W, H, wide ? -pose.shift * W : 0, wide ? 0 : H * 0.07, W, H)
    },
    resize(w, h) {
      W = w
      H = h
      camera.aspect = w / h
      // Tall, narrow screens need a wider view to fit the knot
      const zoomOut = Math.max(1, 1 / camera.aspect)
      camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * zoomOut))
      camera.updateProjectionMatrix()
    },
  }
}
