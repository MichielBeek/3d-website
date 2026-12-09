// A small photo studio: soft light panels in a dark room. The knots reflect it.
import * as THREE from 'three'

export function createStudio(renderer) {
  const room = new THREE.Scene()
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.035, 0.05, 0.055), side: THREE.BackSide }),
  )
  room.add(shell)

  const panel = (x, y, z, w, h, color, power) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
    )
    m.position.set(x, y, z)
    m.lookAt(0, 0, 0)
    room.add(m)
  }
  panel(-7, 8, 7, 8, 6, '#fff3e4', 9) // main softbox, upper left
  panel(10, 2, 3, 2, 12, '#d8f3ff', 6) // tall strip on the right
  panel(0, 10, -8, 14, 3, '#ffffff', 6) // hair light from behind
  panel(0, -10, 4, 14, 8, '#1f7f86', 0.7) // faint teal bounce from below
  panel(-11, -2, -2, 2, 8, '#ffd9c8', 2.5) // thin warm strip on the left

  const pmrem = new THREE.PMREMGenerator(renderer)
  const texture = pmrem.fromScene(room, 0.02).texture
  pmrem.dispose()
  room.traverse((o) => {
    o.geometry?.dispose()
    o.material?.dispose()
  })
  return texture
}
