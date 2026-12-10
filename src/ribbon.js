// The brush: it paints two Japanese characters, stroke by stroke. Everything past "progress" is hidden.
import * as THREE from 'three'
import { KANJI } from './kanji.js'

const START = '#ff0000'
const END = '#8c0000'
const STEPS = 60 // pieces per stroke
const AIR = 0.35 // how long the brush is in the air between two strokes; 1 = as long as painting that distance

// How hard the brush presses: how wide the stroke is at u, from 0 (its start) to 1 (its end)
const ramp = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
function pressure(kind, u, corner) {
  if (kind === 'dot') return 0.4 + 0.85 * ramp(0, 0.75, u)
  const start = 0.72 + 0.4 * ramp(0, 0.05, u) - 0.24 * ramp(0.06, 0.3, u)
  if (kind === 'sweep') return start * (1 - 0.78 * ramp(0.35, 1, u))
  return start + 0.2 * ramp(0.8, 0.97, u) + corner * 0.22
}

// Turns a stroke into points at equal distances, with the sharpest corners taken off
function trace(d) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', d)
  const length = path.getTotalLength()
  const raw = Array.from({ length: STEPS + 1 }, (_, i) => path.getPointAtLength((length * i) / STEPS))
  return raw.map((p, i) => {
    const n = Math.min(1, i, STEPS - i)
    const near = raw.slice(i - n, i + n + 1)
    return new THREE.Vector2(near.reduce((s, q) => s + q.x, 0) / near.length, near.reduce((s, q) => s + q.y, 0) / near.length)
  })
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
      attribute vec2 aAlong; // x: distance along the stroke, y: -1 to 1 across the brush
      attribute vec3 aStroke; // x: where the stroke starts on the whole route, y: its length, z: its number
      varying vec2 vAlong;
      varying vec3 vStroke;
      void main() {
        vAlong = aAlong;
        vStroke = aStroke;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTip, uLength, uRadius;
      uniform vec3 uStart, uEnd;
      varying vec2 vAlong;
      varying vec3 vStroke;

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
        float s = vAlong.x / uRadius + vStroke.z * 37.0; // distance along, counted in brush widths
        float y = vAlong.y;                               // -1 to 1 across the brush
        float toTip = (uTip - vStroke.x - vAlong.x) / uRadius;

        // Each bristle leaves its own thin track
        float fine = noise(vec2(s * 0.10, y * 20.0 + 40.0));
        float wide = noise(vec2(s * 0.06 + 9.0, y * 7.0));
        float bristle = fine * 0.6 + wide * 0.4;

        // Bristles stop at different lengths, so the tip is ragged instead of round
        float reach = noise(vec2(y * 17.0 + 3.0, 1.5)) * 0.65 + noise(vec2(y * 5.0, 8.5)) * 0.35;
        float end = toTip - (0.15 + reach * 2.2 + y * y * 0.5);
        // Finished strokes keep a soft start and a slightly ragged end
        end = min(end, vAlong.x / uRadius - y * y * 0.55 - reach * 0.15);
        end = min(end, (vStroke.y - vAlong.x) / uRadius - y * y * 0.45 - reach * 0.5);

        // The pressure on the brush varies slowly, so the width does too
        float edge = 0.97 - 0.09 * noise(vec2(s * 0.12, sign(y) * 5.0));

        // The paint runs dry near the tip, and slightly along the edges
        float dry = smoothstep(9.0, 0.0, toTip) * 0.6 + smoothstep(0.55, 1.0, vAlong.x / vStroke.y) * 0.22 + smoothstep(0.5, 1.0, abs(y)) * 0.50;
        float px = fwidth(y) * 1.2;
        float alpha = smoothstep(edge, edge - px * 1.5, abs(y));
        alpha *= smoothstep(0.0, 0.18, end);
        alpha *= smoothstep(dry - 0.10, dry + 0.06, bristle + 0.08);
        if (alpha < 0.01) discard;

        vec3 color = mix(uStart, uEnd, smoothstep(0.0, 1.0, (vStroke.x + vAlong.x) / uLength));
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
      // Side by side on a wide screen, below each other on a narrow one
      const wide = w > h
      const gutter = Math.max(20, Math.min(80, w * 0.045))
      const size = wide ? Math.min(h * 0.64, (w - gutter * 2) / 2.1) : Math.min(w * 0.74, h * 0.35)
      const step = size * (wide ? 1.04 : 1.0)
      const scale = size / 109
      const left = wide ? w - gutter - size * 2.04 + size * 0.06 : (w - size) / 2
      const top = wide ? h * 0.05 : h * 0.05
      const radius = size * 0.034
      const position = []
      const along = []
      const stroke = []
      const index = []
      let route = 0
      let number = 0
      let before = null
      KANJI.forEach(({ strokes }, k) => {
        const x0 = left + (wide ? k * step : 0)
        const y0 = top + (wide ? 0 : k * step)
        const thick = radius * (strokes.length > 12 ? 0.82 : 1)
        for (const [kind, d] of strokes) {
          const pts = trace(d).map((p) => new THREE.Vector2(x0 + p.x * scale, -(y0 + p.y * scale)))
          if (before) route += before.distanceTo(pts[0]) * AIR
          before = pts[STEPS]
          const dirs = pts.map((_, i) => new THREE.Vector2().subVectors(pts[Math.min(i + 1, STEPS)], pts[Math.max(i - 1, 0)]).normalize())
          const turn = dirs.map((v, i) => 1 - v.dot(dirs[Math.max(i - 4, 0)]))
          let gone = 0
          const base = position.length / 3
          const length = pts.reduce((sum, p, i) => sum + (i ? p.distanceTo(pts[i - 1]) : 0), 0)
          pts.forEach((p, i) => {
            if (i) gone += p.distanceTo(pts[i - 1])
            const corner = Math.max(...turn.slice(Math.max(0, i - 2), i + 6))
            const r = thick * pressure(kind, i / STEPS, Math.min(1, corner))
            for (const side of [-1, 1]) {
              position.push(p.x - dirs[i].y * r * side, p.y + dirs[i].x * r * side, 0)
              along.push(gone, side)
              stroke.push(route, length, number)
            }
            if (i < STEPS) {
              const q = base + i * 2
              index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2)
            }
          })
          route += length
          number++
        }
      })
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
      g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 2))
      g.setAttribute('aStroke', new THREE.Float32BufferAttribute(stroke, 3))
      g.setIndex(index)
      mesh.geometry.dispose()
      mesh.geometry = g
      uniforms.uLength.value = route
      uniforms.uRadius.value = radius
    },
    // Keep the characters glued to their section while the page scrolls
    update(top, viewW, viewH) {
      // A bit past the end, so the last stroke gets all its paint
      uniforms.uTip.value = this.progress * (uniforms.uLength.value + uniforms.uRadius.value * 10)
      mesh.position.y = -top
      camera.right = viewW
      camera.bottom = -viewH
      camera.updateProjectionMatrix()
    },
  }
}
