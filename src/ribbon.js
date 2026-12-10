// The brush: it paints two Japanese characters, stroke by stroke, on a wavy slope.
// Everything past "progress" is hidden.
import * as THREE from 'three'
import { KANJI } from './kanji.js'

const START = '#ff0000'
const END = '#8c0000'
const STEPS = 60 // pieces per stroke
const AIR = 0.35 // how long the brush is in the air between two strokes; 1 = as long as painting that distance
const RADIUS = 0.037 // half the width of the brush; a character is 1 wide
const STRETCH = 1.45 // the characters are longer than wide, because you look at them from low down
const FOV = 30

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

// The slope: every point of the paper, the paint and the splashes gets its height from here.
// x runs to the right, z towards you. The terraces run down to the bottom right.
const SLOPE = /* glsl */ `
  uniform float uTime;
  uniform vec3 uMouse; // x, z, strength
  uniform vec3 uRing;  // x, z, seconds since the shockwave started

  float ring(vec2 p) {
    float far = (length(p - uRing.xy) - uRing.z * 1.9) / 0.17;
    return exp(-far * far) * exp(-uRing.z * 1.1);
  }
  float slope(vec2 p) {
    float s = p.x + 0.6 * p.y;
    float h = -0.25 * p.x - 0.22 * p.y;
    h -= 0.11 * sin(2.5 * s + 0.35 * sin(p.y * 1.3) + 0.35 * sin(uTime * 0.5));
    h += 0.022 * sin(p.x * 3.1 - p.y * 2.3 - uTime * 0.9);
    vec2 m = p - uMouse.xy;
    float d = sqrt(dot(m, m) + 0.04); // never quite 0, so there is no sharp point under the mouse
    h += 0.084 * uMouse.z * sin(d * 15.0 - uTime * 2.0) * exp(-dot(m, m) * 4.0);
    return h + ring(p) * 0.15;
  }
  vec3 slopeNormal(vec2 p) {
    float h = slope(p);
    return normalize(vec3(h - slope(p + vec2(0.01, 0.0)), 0.01, h - slope(p + vec2(0.0, 0.01))));
  }
`
const NOISE = /* glsl */ `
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
`

// White paper with soft shadows
const PAPER = {
  vertexShader: `
    ${SLOPE}
    varying vec2 vPlace;
    void main() {
      vPlace = position.xz;
      gl_Position = projectionMatrix * viewMatrix * vec4(position.x, slope(position.xz), position.z, 1.0);
    }`,
  fragmentShader: `
    ${SLOPE}
    varying vec2 vPlace;
    void main() {
      vec3 n = slopeNormal(vPlace);
      float light = dot(n, normalize(vec3(0.75, 0.75, -0.2)));
      float shade = clamp((0.9 - light) * 0.85, 0.0, 0.3);
      shade += ring(vPlace) * 0.1;
      // Fades into the white page
      float fade = 1.0 - smoothstep(1.1, 3.4, length(vPlace * vec2(0.85, 0.95)));
      gl_FragColor = vec4(mix(vec3(1.0), vec3(0.16, 0.07, 0.06), shade * fade), 1.0);
      #include <colorspace_fragment>
    }`,
}

// The paint. SHADOW draws the same shape once more, as its shadow on the paper.
const PAINT = {
  vertexShader: `
    ${SLOPE}
    uniform float uTip, uRadius;
    attribute vec2 aAlong;  // x: distance along the stroke, y: -1 to 1 across the brush
    attribute vec3 aStroke; // x: where the stroke starts on the whole route, y: its length, z: its number
    attribute vec2 aSide;   // the direction across the brush
    varying vec2 vAlong, vSide, vPlace;
    varying vec3 vStroke, vWorld;
    void main() {
      vAlong = aAlong;
      vStroke = aStroke;
      vSide = aSide;
      vPlace = position.xz;
      // Near the brush the paint curls up off the paper; a shockwave throws it up too
      float curl = smoothstep(10.0, 0.0, (uTip - aStroke.x - aAlong.x) / uRadius);
      float lift = curl * curl * 0.2 + ring(vPlace) * 0.22;
      vec2 p = vPlace;
      #ifdef SHADOW
        p += vec2(0.5, 0.35) * lift + vec2(0.008, 0.008);
        lift = 0.0;
      #else
        lift += 0.006;
      #endif
      vWorld = vec3(p.x, slope(p) + 0.004 + lift, p.y);
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: `
    ${SLOPE}
    ${NOISE}
    uniform float uTip, uLength, uRadius;
    uniform vec3 uStart, uEnd;
    varying vec2 vAlong, vSide, vPlace;
    varying vec3 vStroke, vWorld;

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

      #ifdef SHADOW
        gl_FragColor = vec4(0.12, 0.0, 0.0, alpha * 0.2);
      #else
        vec3 color = mix(uStart, uEnd, smoothstep(0.0, 1.0, (vStroke.x + vAlong.x) / uLength));
        color *= 0.84 + 0.30 * bristle;    // streaks of thicker and thinner paint

        // Fresh paint is wet: it shines, and it glows like the logo
        float wet = smoothstep(26.0, 2.0, toTip);
        float wave = ring(vPlace);
        color = mix(color, vec3(1.0, 0.16, 0.02), clamp(wet * 0.5 + wave, 0.0, 1.0));
        vec3 side = vec3(vSide.x, 0.0, vSide.y);
        vec3 n = normalize(slopeNormal(vPlace) + side * (y * 0.45 + (bristle - 0.5) * 0.9));
        vec3 halfway = normalize(normalize(cameraPosition - vWorld) + normalize(vec3(-0.5, 0.9, -0.7)));
        float gloss = pow(max(dot(n, halfway), 0.0), 34.0);
        // Now and then a streak of light slides over the characters
        float streak = (vPlace.x + vPlace.y * 0.35 - (mod(uTime, 5.0) * 1.7 - 2.4)) / 0.1;
        color += gloss * (0.3 + 0.6 * wet) + exp(-streak * streak) * 0.35 * (0.5 + bristle) + wave * 0.12;
        gl_FragColor = vec4(color, alpha);
      #endif
      #include <colorspace_fragment>
    }`,
}

// Drops of paint that fly off the brush and stay on the paper where they land
const DROPS = {
  vertexShader: `
    ${SLOPE}
    uniform float uTip, uPixels;
    attribute vec2 aLand;
    attribute vec3 aDrop; // x: when it leaves the brush, y: its size, z: how high it flies
    varying float vAge;
    void main() {
      float age = clamp((uTip - aDrop.x) / 0.2, 0.0, 1.0);
      vAge = age;
      vec2 p = mix(position.xz, aLand, 1.0 - (1.0 - age) * (1.0 - age));
      // It starts at the height of the curling paint, and falls from there
      float up = 0.17 * (1.0 - age) * (1.0 - age) + aDrop.z * 4.0 * age * (1.0 - age) + ring(p) * 0.35;
      gl_Position = projectionMatrix * viewMatrix * vec4(p.x, slope(p) + 0.012 + up, p.y, 1.0);
      gl_PointSize = age <= 0.0 ? 0.0 : aDrop.y * uPixels / gl_Position.w;
      if (age <= 0.0) gl_Position = vec4(9.0, 9.0, 9.0, 1.0);
    }`,
  fragmentShader: `
    varying float vAge;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      p.y *= mix(1.0, 1.7, smoothstep(0.85, 1.0, vAge)); // flat once it has landed
      float r = length(p);
      float alpha = 1.0 - smoothstep(0.75, 1.0, r);
      if (alpha < 0.01) discard;
      vec3 color = mix(vec3(1.0, 0.1, 0.01), vec3(0.6, 0.0, 0.0), vAge);
      color += (1.0 - smoothstep(0.1, 0.3, length(p - vec2(-0.3, -0.35)))) * 0.6 * (1.0 - vAge * 0.7);
      gl_FragColor = vec4(color, alpha);
      #include <colorspace_fragment>
    }`,
}

export function createRibbon(calm) {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40)
  const uniforms = {
    uTip: { value: 0 },
    uLength: { value: 1 },
    uRadius: { value: RADIUS },
    uPixels: { value: 1 },
    uStart: { value: new THREE.Color(START) },
    uEnd: { value: new THREE.Color(END) },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector3() },
    uRing: { value: new THREE.Vector3(0, 0, 99) },
  }
  const make = (shader, extra) => new THREE.ShaderMaterial({ uniforms, ...shader, ...extra })
  const soft = { transparent: true, depthWrite: false, side: THREE.DoubleSide }
  const layer = (object, order) => {
    object.frustumCulled = false
    object.renderOrder = order
    scene.add(object)
    return object
  }
  const ground = new THREE.PlaneGeometry(9, 9, 150, 150).rotateX(-Math.PI / 2)
  layer(new THREE.Mesh(ground, make(PAPER, { side: THREE.DoubleSide })), 0)
  const shadow = layer(new THREE.Mesh(new THREE.BufferGeometry(), make(PAINT, { ...soft, defines: { SHADOW: 1 } })), 1)
  const mesh = layer(new THREE.Mesh(shadow.geometry, make(PAINT, soft)), 2)
  const drops = layer(new THREE.Points(new THREE.BufferGeometry(), make(DROPS, soft)), 3)

  let wide = null
  let path = [] // where the brush is along the route
  function build() {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const data = { position: [], along: [], stroke: [], side: [], index: [] }
    const splash = { position: [], land: [], drop: [] }
    path = []
    let route = 0
    let number = 0
    let before = null
    KANJI.forEach(({ strokes }, k) => {
      const x0 = wide ? (k - 0.5) * 1.06 : 0
      const y0 = wide ? 0 : (k - 0.5) * 1.02
      const thick = RADIUS * (strokes.length > 12 ? 0.82 : 1)
      for (const [kind, d] of strokes) {
        const pts = trace(d).map((p) => new THREE.Vector2(x0 + p.x / 109 - 0.5, y0 + p.y / 109 - 0.5))
        if (before) route += before.distanceTo(pts[0]) * AIR
        before = pts[STEPS]
        const dirs = pts.map((_, i) => new THREE.Vector2().subVectors(pts[Math.min(i + 1, STEPS)], pts[Math.max(i - 1, 0)]).normalize())
        const turn = dirs.map((v, i) => 1 - v.dot(dirs[Math.max(i - 4, 0)]))
        let gone = 0
        const base = data.position.length / 3
        const length = pts.reduce((sum, p, i) => sum + (i ? p.distanceTo(pts[i - 1]) : 0), 0)
        pts.forEach((p, i) => {
          if (i) gone += p.distanceTo(pts[i - 1])
          const corner = Math.max(...turn.slice(Math.max(0, i - 2), i + 6))
          const r = thick * pressure(kind, i / STEPS, Math.min(1, corner))
          const [sx, sy] = [-dirs[i].y, dirs[i].x]
          for (const side of [-1, 1]) {
            data.position.push(p.x + sx * r * side, 0, (p.y + sy * r * side) * STRETCH)
            data.along.push(gone, side)
            data.stroke.push(route, length, number)
            data.side.push(sx, sy)
          }
          path.push({ at: route + gone, x: p.x, z: p.y * STRETCH })
          if (i < STEPS) {
            const q = base + i * 2
            data.index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2)
          }
          // Drops: they leave the wet edge of the paint at this very spot, and land close beside the stroke
          const last = i === STEPS
          const count = last ? 4 : i % 7 === 3 ? 1 : 0
          for (let n = 0; n < count; n++) {
            const side = random() < 0.5 ? -1 : 1
            const from = side * r * random() * 0.9
            const out = side * (r + 0.004 + random() ** 2 * 0.03) * (last ? random() : 1)
            const ahead = 0.01 + random() * (last ? 0.05 : 0.02)
            splash.position.push(p.x + sx * from, 0, (p.y + sy * from) * STRETCH)
            splash.land.push(p.x + sx * out + dirs[i].x * ahead, (p.y + sy * out + dirs[i].y * ahead) * STRETCH)
            // The paint shows up a little after the tip passes, see "end" in the shader
            splash.drop.push(route + gone + RADIUS * 1.3, 0.003 + random() ** 4 * 0.01, 0.02 + random() * 0.07)
          }
        })
        route += length
        number++
      }
    })
    const fill = (g, list) => {
      for (const [name, values, n] of list) g.setAttribute(name, new THREE.Float32BufferAttribute(values, n))
      return g
    }
    mesh.geometry.dispose()
    drops.geometry.dispose()
    mesh.geometry = shadow.geometry = fill(new THREE.BufferGeometry(), [
      ['position', data.position, 3], ['aAlong', data.along, 2], ['aStroke', data.stroke, 3], ['aSide', data.side, 2],
    ]).setIndex(data.index)
    drops.geometry = fill(new THREE.BufferGeometry(), [['position', splash.position, 3], ['aLand', splash.land, 2], ['aDrop', splash.drop, 3]])
    uniforms.uLength.value = route
  }

  // ---- Camera and mouse ----
  let far = 4 // how far away the camera is when you see the whole word
  let finished = false
  let look = { x: 0, y: 0 }
  const aim = new THREE.Vector3()
  const want = new THREE.Vector3()
  const ray = new THREE.Raycaster()
  const floor = new THREE.Plane(new THREE.Vector3(0.25, 1, 0.22).normalize(), 0) // the slope without its waves
  const spot = new THREE.Vector3()
  const onPaper = (x, y) => {
    ray.setFromCamera({ x, y }, camera)
    return ray.ray.intersectPlane(floor, spot)
  }
  const mix = THREE.MathUtils.lerp

  return {
    scene,
    camera,
    progress: 0,
    reveal: calm ? 1 : 0, // 0: close to the brush, 1: the whole word
    pointer: { x: 0, y: 0, active: false },
    click(x, y) {
      if (!calm && onPaper(x, y)) uniforms.uRing.value.set(spot.x, spot.z, 0)
    },
    resize(w, h, pixelRatio) {
      const side = w > h
      if (side !== wide) {
        wide = side
        build()
      }
      camera.aspect = w / h
      const tan = Math.tan((FOV * Math.PI) / 360)
      far = Math.max((wide ? 2.4 : 1.2) / (2 * tan * camera.aspect), (wide ? 1.7 : 2.45) / (2 * tan))
      // The word stands a bit above the middle, so the title has room
      camera.setViewOffset(w, h, wide ? -w * 0.05 : 0, h * (wide ? 0.08 : 0.145), w, h)
      uniforms.uPixels.value = (h * pixelRatio) / (2 * tan)
    },
    update(dt) {
      // A bit past the end, so the last stroke gets all its paint
      const tip = (uniforms.uTip.value = this.progress * (uniforms.uLength.value + RADIUS * 24))
      if (!calm) uniforms.uTime.value += dt
      uniforms.uRing.value.z += dt

      // The word is finished: a shockwave runs through it
      if (this.progress > 0.985 && !finished && !calm) uniforms.uRing.value.set(0, 0, 0)
      finished = this.progress > (finished ? 0.95 : 0.985)

      // The camera swings along with the brush and ends at 30 degrees above the slope
      const p = this.pointer
      const ease = 1 - Math.exp(-dt * 3)
      look.x += ((p.active && !calm ? p.x : 0) - look.x) * ease
      look.y += ((p.active && !calm ? p.y : 0) - look.y) * ease
      const zoom = this.reveal * this.reveal * (3 - 2 * this.reveal)
      const here = path.find((q) => q.at >= tip) ?? path[path.length - 1]
      want.set(here.x, -0.25 * here.x - 0.22 * here.z, here.z).multiplyScalar(0.75 * (1 - zoom))
      aim.lerp(want, calm ? 1 : ease)
      const turn = mix(mix(-0.5, 0.4, this.progress), 0, zoom) + look.x * 0.14
      const height = THREE.MathUtils.degToRad(mix(25, 30, zoom)) - look.y * 0.07
      const distance = far * mix(0.62, 1, zoom)
      camera.position
        .set(Math.sin(turn) * Math.cos(height), Math.sin(height), Math.cos(turn) * Math.cos(height))
        .multiplyScalar(distance)
        .add(aim)
      camera.lookAt(aim)
      camera.updateMatrixWorld()

      // The paper ripples under the mouse
      const m = uniforms.uMouse.value
      const on = p.active && !calm && onPaper(p.x, p.y)
      // It trails slowly behind the mouse
      const slow = 1 - Math.exp(-dt * 1.5)
      if (on && m.z < 0.02) m.set(spot.x, spot.z, m.z)
      else if (on) m.set(mix(m.x, spot.x, slow), mix(m.y, spot.z, slow), m.z)
      m.z += ((on ? 1 : 0) - m.z) * slow
    },
  }
}
