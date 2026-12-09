// The opening screen: small knots fly in past the camera and gather into a pile.
// Their paths come from finale.blend, so you can change them in Blender.
import * as THREE from 'three'
import { createKnots } from './knots.js'

const FPS = 30
const GATHER = 230 // frame where the knots start, same as in build_finale.py
const PILE = -16 // how far back the pile sits in the Blender scene

export function createOpening(gltf, clip, smallKnot, studio, calm) {
  const scene = new THREE.Scene()
  scene.environment = studio
  scene.environmentIntensity = 1.25
  const key = new THREE.DirectionalLight('#fff3e4', 3)
  key.position.set(-4, 7, 7)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 22 })
  key.shadow.normalBias = 0.03
  key.shadow.radius = 5
  scene.add(key)

  const knots = createKnots(smallKnot)
  const pile = new THREE.Group()
  pile.add(...knots.meshes)
  scene.add(pile)
  const paths = Array.from({ length: knots.max }, (_, i) => gltf.scene.getObjectByName(`Knot${String(i + 1).padStart(2, '0')}`))

  const mixer = new THREE.AnimationMixer(gltf.scene)
  mixer.clipAction(clip).play()
  const start = GATHER / FPS
  const end = clip.duration - 0.001

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60)
  camera.position.z = 12
  const look = { x: 0, y: 0 } // where the mouse is, from -1 to 1
  const at = new THREE.Vector3()
  let time = calm ? end : start
  let sway = 0

  return {
    scene,
    camera,
    look,
    setShadows(on) {
      key.castShadow = on
    },
    update(dt) {
      time = Math.min(time + dt, end)
      mixer.setTime(time)
      paths.forEach((p, i) => knots.place(i, at.copy(p.position).setZ(p.position.z - PILE), p.quaternion))
      knots.done()
      if (calm) return
      // The whole pile turns slowly from side to side, and a little towards the mouse
      sway += dt
      const ease = 1 - Math.exp(-3 * dt)
      pile.rotation.y += (Math.sin(sway * 0.35) * 0.22 + look.x * 0.2 - pile.rotation.y) * ease
      pile.rotation.x += (Math.sin(sway * 0.27) * 0.08 - look.y * 0.12 - pile.rotation.x) * ease
    },
    resize(w, h) {
      camera.aspect = w / h
      const wide = w > h
      const zoomOut = Math.max(1, 1 / camera.aspect)
      camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(35 / 2)) * zoomOut))
      camera.setViewOffset(w, h, wide ? -w * 0.14 : 0, wide ? 0 : h * 0.07, w, h)
      camera.updateProjectionMatrix()
    },
  }
}
