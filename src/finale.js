// The big knot at the end. "pose" is moved by scrolling, see main.js.
import * as THREE from 'three'

export function createFinale(mesh, environment, calm) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.5
  const key = new THREE.DirectionalLight('#ffffff', 1.8)
  key.position.set(-3, 5, 6)
  scene.add(key)

  mesh.material.side = THREE.FrontSide
  const holder = new THREE.Group()
  holder.add(mesh)
  scene.add(holder)

  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 40)
  camera.position.z = 8
  const pose = { x: 0, y: 0, scale: 1, rx: 0, ry: 0, rz: 0 }
  let time = 0

  return {
    scene,
    camera,
    pose,
    update(dt) {
      if (!calm) time += dt
      const halfH = Math.tan(THREE.MathUtils.degToRad(14)) * 8
      const narrow = camera.aspect < 1
      holder.position.set(
        narrow ? pose.x * 0.25 * halfH * camera.aspect : pose.x * halfH * camera.aspect,
        (narrow ? 0.28 : pose.y) * halfH + Math.sin(time * 0.9) * 0.05,
        0,
      )
      holder.rotation.set(pose.rx + Math.sin(time * 0.7) * 0.05, pose.ry, pose.rz)
      holder.scale.setScalar(pose.scale * (narrow ? Math.min(0.75, camera.aspect * 1.2) : 1))
    },
    resize(w, h) {
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
  }
}
