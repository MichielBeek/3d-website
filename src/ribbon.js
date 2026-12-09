// The ribbon: a brush stroke along a curve. Everything past "progress" is hidden.
import * as THREE from 'three'

// Handles that steer the curve, as a share of the section's width and height (0,0 = top left).
// The curve bends towards them without touching them, which keeps it perfectly smooth.
const HANDLES = [
  [-0.35, 0.1], [0.2, 0.03], [0.98, 0.05], [1.0, 0.42], [0.42, 0.52], [0.38, 0.2],
  [0.88, 0.22], [0.66, 0.62], [0.02, 0.58], [0.1, 0.95], [0.62, 0.86], [1.35, 0.9],
]
const START = '#4a8cff'
const END = '#6fead6'
const SEGMENTS = 400

class SmoothCurve extends THREE.Curve {
  constructor(points) {
    super()
    this.points = points
  }
  // Uniform cubic B-spline: direction and bend both change gradually
  getPoint(t, target = new THREE.Vector3()) {
    const spans = this.points.length - 3
    const i = Math.min(Math.floor(t * spans), spans - 1)
    const u = t * spans - i
    const v = 1 - u
    const w = [v * v * v, 3 * u * u * u - 6 * u * u + 4, -3 * u * u * u + 3 * u * u + 3 * u + 1, u * u * u]
    target.set(0, 0, 0)
    w.forEach((k, n) => target.addScaledVector(this.points[i + n], k / 6))
    return target
  }
}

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

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 345.45));
        p += dot(p, p + 34.345);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }

      void main() {
        if (uTip <= 0.0) discard;
        float s = vAlong.x / uRadius;      // distance along, counted in brush widths
        float y = vAlong.y / uRadius;      // -1 to 1 across the brush
        float toTip = (uTip - vAlong.x) / uRadius;

        // Each bristle leaves its own thin track
        float fine = noise(vec2(s * 0.10, y * 26.0 + 40.0));
        float wide = noise(vec2(s * 0.06 + 9.0, y * 7.0));
        float bristle = fine * 0.6 + wide * 0.4;

        // Bristles stop at different lengths, so the tip is ragged instead of round
        float reach = noise(vec2(y * 17.0 + 3.0, 1.5)) * 0.65 + noise(vec2(y * 5.0, 8.5)) * 0.35;
        float end = toTip - (0.15 + reach * 2.2 + y * y * 0.5);

        // The pressure on the brush varies slowly, so the width does too
        float edge = 0.97 - 0.09 * noise(vec2(s * 0.12, sign(y) * 5.0));

        // The paint runs dry near the tip, and slightly along the edges
        float dry = smoothstep(9.0, 0.0, toTip) * 0.66 + smoothstep(0.5, 1.0, abs(y)) * 0.50;
        float px = fwidth(y) * 1.2;
        float alpha = smoothstep(edge, edge - px * 1.5, abs(y));
        alpha *= smoothstep(0.0, 0.18, end);
        alpha *= smoothstep(dry - 0.10, dry + 0.06, bristle + 0.08);
        if (alpha < 0.01) discard;

        vec3 color = mix(uStart, uEnd, smoothstep(0.0, 1.0, vAlong.x / uLength));
        color *= 0.84 + 0.30 * bristle;    // streaks of thicker and thinner paint
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
  mesh.frustumCulled = false
  scene.add(mesh)

  return {
    scene,
    camera,
    progress: 0,
    resize(w, h) {
      const curve = new SmoothCurve(HANDLES.map(([x, y]) => new THREE.Vector3(x * w, -y * h, 0)))
      curve.arcLengthDivisions = 1500
      const length = curve.getLength()
      const radius = Math.max(18, Math.min(44, w * 0.026))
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
    // Keep the ribbon glued to its section while the page scrolls
    update(top, viewW, viewH) {
      // Run a little past the end so the ragged tip leaves the screen
      uniforms.uTip.value = this.progress * (uniforms.uLength.value + uniforms.uRadius.value * 3)
      mesh.position.y = -top
      camera.right = viewW
      camera.bottom = -viewH
      camera.updateProjectionMatrix()
    },
  }
}
