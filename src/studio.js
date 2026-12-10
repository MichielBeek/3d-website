// A small photo studio: soft light panels in a dark room with red lamps. Everything reflects it.
// "red" says how strong the red lamps are; the products get less of it, so their own colours show.
import * as THREE from 'three'

// Turns the shadows of a lamp on or off. Not with castShadow: then the graphics card would have to
// prepare everything again, and the page would freeze for a moment.
export function showShadows(lamp, on) {
  lamp.shadow.intensity = on ? 1 : 0
  lamp.shadow.autoUpdate = on
}

export function createStudio(renderer, red = 1) {
  const room = new THREE.Scene()
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.MeshBasicMaterial({ color: red === 1 ? new THREE.Color(0.03, 0.006, 0.006) : new THREE.Color(0.1, 0.1, 0.105), side: THREE.BackSide }),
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
  panel(-7, 8, 7, 8, 6, '#ffffff', 8) // main softbox, upper left
  panel(10, 2, 3, 2.5, 12, '#ff0000', 9 * red) // tall red strip on the right
  panel(0, 10, -8, 14, 3, '#ff1a10', 9 * red) // red light from behind
  panel(0, -10, 4, 14, 8, '#ff0000', 0.5 * red) // red bounce from below
  panel(-11, -2, -2, 2, 8, '#ffffff', 3) // thin white strip on the left
  if (red < 1) {
    panel(5, 4, 10, 7, 3, '#ffffff', 5) // a second softbox, front right
    panel(0, -3, 12, 16, 2, '#ffffff', 1.5) // and a low strip in front
  }

  const pmrem = new THREE.PMREMGenerator(renderer)
  const texture = pmrem.fromScene(room, 0.02).texture
  pmrem.dispose()
  room.traverse((o) => {
    o.geometry?.dispose()
    o.material?.dispose()
  })
  return texture
}
