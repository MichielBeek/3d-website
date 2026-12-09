// The film: a band ties itself into a knot and the camera flies through it.
// All movement comes from finale.blend. "pose" is moved by scrolling, see main.js.
import * as THREE from 'three'

const FPS = 30
const TIED = 130 // frame where the two ends meet, same as in build_finale.py

export function createFinale(gltf, clip, environment) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.5
  scene.add(gltf.scene)

  const key = new THREE.DirectionalLight('#ffffff', 2)
  key.position.set(-4, 7, 7)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 22 })
  key.shadow.normalBias = 0.03
  key.shadow.radius = 5
  scene.add(key)

  gltf.scene.traverse((o) => {
    if (!o.isMesh) return
    o.frustumCulled = false
    o.castShadow = o.receiveShadow = true
    o.material.side = THREE.FrontSide
  })
  const band = gltf.scene.getObjectByName('Band') // open, while it is being tied
  const loop = gltf.scene.getObjectByName('Loop') // closed, without a seam

  const mixer = new THREE.AnimationMixer(gltf.scene)
  mixer.clipAction(clip).play()

  const camera = gltf.cameras[0]
  const fov = camera.fov
  const pose = { frame: 0, shift: 0 } // shift: how far the picture moves right, as a share of the width
  let W = 1
  let H = 1

  return {
    scene,
    camera,
    pose,
    setShadows(on) {
      key.castShadow = on
    },
    update() {
      mixer.setTime(pose.frame / FPS)
      const tied = pose.frame >= TIED
      band.visible = !tied
      loop.visible = tied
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
