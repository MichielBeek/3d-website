// The ribbon: a flat strip along a curve. Everything past "progress" is hidden.
import * as THREE from 'three'

// Curve points, as a share of the section's width and height (0,0 = top left)
const POINTS = [
  [-0.08, 0.1], [0.25, 0.075], [0.58, 0.11], [0.81, 0.2], [0.87, 0.32], [0.76, 0.42], [0.58, 0.435],
  [0.45, 0.365], [0.47, 0.275], [0.6, 0.245], [0.7, 0.32], [0.65, 0.46], [0.45, 0.56], [0.2, 0.64],
  [0.1, 0.75], [0.22, 0.855], [0.5, 0.87], [0.82, 0.87], [1.1, 0.95],
]
const START = '#4a8cff'
const END = '#6fead6'
const SEGMENTS = 320

export function createRibbon() {
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -1, 1)
  const uniforms = {
    uTip: { value: 0 },
    uLength: { value: 1 },
    uRadius: { value: 20 },
    uStart: { value: new THREE.Color(START) },
    uEnd: { value: new THREE.Color(END) },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec2 aAlong; // x: distance along the ribbon, y: distance from its middle
      varying vec2 vAlong;
      void main() {
        vAlong = aAlong;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTip, uLength, uRadius;
      uniform vec3 uStart, uEnd;
      varying vec2 vAlong;
      void main() {
        if (uTip <= 0.0) discard;
        // Past the tip, measure from the tip itself: that makes the round end
        float d = length(vec2(max(vAlong.x - uTip, 0.0), vAlong.y));
        float alpha = 1.0 - smoothstep(uRadius - 1.2, uRadius, d);
        if (alpha <= 0.0) discard;
        gl_FragColor = vec4(mix(uStart, uEnd, smoothstep(0.0, 1.0, vAlong.x / uLength)), alpha);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
  mesh.frustumCulled = false
  scene.add(mesh)

  return {
    scene,
    progress: 0,
    resize(w, h) {
      const curve = new THREE.CatmullRomCurve3(POINTS.map(([x, y]) => new THREE.Vector3(x * w, -y * h, 0)), false, 'catmullrom', 0.5)
      curve.arcLengthDivisions = 1000
      const length = curve.getLength()
      const radius = Math.max(13, Math.min(26, w * 0.016))
      const position = []
      const along = []
      const index = []
      for (let i = 0; i <= SEGMENTS; i++) {
        const t = i / SEGMENTS
        const p = curve.getPointAt(t)
        const dir = curve.getTangentAt(t)
        for (const side of [-1, 1]) {
          position.push(p.x - dir.y * radius * side, p.y + dir.x * radius * side, 0)
          along.push(t * length, radius * side)
        }
        if (i < SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
      g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 2))
      g.setIndex(index)
      mesh.geometry.dispose()
      mesh.geometry = g
      uniforms.uLength.value = length
      uniforms.uRadius.value = radius
    },
    camera,
    // Keep the ribbon glued to its section while the page scrolls
    update(top, viewW, viewH) {
      uniforms.uTip.value = this.progress * uniforms.uLength.value
      mesh.position.y = -top
      camera.right = viewW
      camera.bottom = -viewH
      camera.updateProjectionMatrix()
    },
  }
}
