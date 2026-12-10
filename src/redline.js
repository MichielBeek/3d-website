// The red line: a glowing ribbon that starts under "Premium ondersteuning.", comes down the page in wide
// swooshes, flows along "Techniek laat ons niet los." and plugs into the ring of the logo.
// The end is a magnet: you can pull it off and put it back.
// It lies on the page itself, measured in pixels from the top of the icons screen, behind the text and
// the 3D. Sparks fly off its tip, light runs along it and it gives way to the mouse.
import * as THREE from 'three'

const STEP = 6 // length of one piece of the line, in pixels
const SPARKS = 70
// Where the line swells to a broad stroke: from thin, up to full width and back, in two places
const SWELL = /* glsl */ `
  uniform vec3 uSwellA, uSwellB; // where it starts, where it's broadest, where it's thin again
  float swell(float s) {
    return max(smoothstep(uSwellA.x, uSwellA.y, s) - smoothstep(uSwellA.y, uSwellA.z, s),
               smoothstep(uSwellB.x, uSwellB.y, s) - smoothstep(uSwellB.y, uSwellB.z, s));
  }
`
// How the line is bent in the vertex shader: it sways a little, and makes way for the mouse
const BEND = /* glsl */ `
  uniform vec2 uSize, uMouse, uShift;
  uniform float uTop, uTime, uPush, uScale, uOffset, uSpeed, uLength, uSway; // uSway 0: holds perfectly still
  ${SWELL}
  vec2 bend(vec2 p, vec2 n, float s) {
    float sway = sin(s * 0.006 - uTime * 1.1) * 3.0;
    // The thin strands twist around the thick one
    float twist = sin(s * 0.017 + uSpeed * uTime + uOffset) * 15.0 * step(0.5, abs(uOffset)) * (1.0 + swell(s) * 1.2);
    // At the very end they come together, into one plug
    float home = 1.0 - smoothstep(uLength - 420.0 * uScale, uLength - 30.0, s);
    p += n * (sway + twist) * uScale * home * uSway;
    p += uShift;
    vec2 d = p + vec2(0.0, uTop) - uMouse;
    return p + normalize(d + 0.001) * uPush * uSway * 26.0 * exp(-dot(d, d) / 9000.0);
  }
  vec4 onScreen(vec2 p) {
    return vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - (p.y + uTop) / uSize.y * 2.0, 0.0, 1.0);
  }
`

// One piece of the line: a rounded stick with a soft glow. Where pieces overlap, the brightest wins,
// so there are no knots or dark seams, also in sharp turns.
const LINE = {
  vertexShader: `
    ${BEND}
    uniform float uTip, uReach, uWide;
    attribute vec4 aEnds, aNormals; // both ends, and the direction across the line there
    attribute vec2 aAlong;          // how far along the line both ends are
    varying vec2 vPlace, vFrom, vTo, vAlong;
    void main() {
      vec2 from = bend(aEnds.xy, aNormals.xy, aAlong.x);
      vec2 to = bend(aEnds.zw, aNormals.zw, aAlong.y);
      // Nothing past the tip
      float far = aAlong.y - aAlong.x;
      float part = clamp((uTip - aAlong.x) / far, 0.0, 1.0);
      to = mix(from, to, part);
      vFrom = from;
      vTo = to;
      vAlong = vec2(aAlong.x, aAlong.x + far * part);
      vec2 d = to - from;
      vec2 u = d / max(length(d), 0.001);
      float room = uReach * (1.0 + uWide * 0.5 * max(swell(aAlong.x), swell(aAlong.y)));
      vec2 p = (position.x < 0.0 ? from - u * room : to + u * room) + vec2(-u.y, u.x) * position.y * room;
      vPlace = p;
      gl_Position = part > 0.0 ? onScreen(p) : vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader: `
    uniform float uTip, uLength, uTime, uCore, uGlow, uStrength, uReach, uTaper, uDim, uWide;
    ${SWELL}
    uniform vec4 uFade; // where it fades away and where it comes back, measured along the line
    varying vec2 vPlace, vFrom, vTo, vAlong;
    void main() {
      vec2 d = vTo - vFrom;
      float h = clamp(dot(vPlace - vFrom, d) / max(dot(d, d), 0.001), 0.0, 1.0);
      float far = length(vPlace - vFrom - d * h);
      float s = mix(vAlong.x, vAlong.y, h);
      // It starts as a hair, thickens, and runs out thin at the very end
      float taper = mix(1.0, smoothstep(0.0, 260.0, s), uTaper);
      float head = exp(-(uTip - s) / 110.0);                             // hot just behind the tip
      float pulse = pow(0.5 + 0.5 * sin(s * 0.011 - uTime * 3.2), 14.0); // light running along it
      float big = swell(s) * uWide;
      float core = uCore * (0.35 + 0.65 * taper) * (1.0 + big) * (1.0 + head * 0.7 / (1.0 + big) + pulse * 0.25);
      float line = 1.0 - smoothstep(core - 0.8, core + 0.8, far);
      float room = uReach * (1.0 + big * 0.5);
      float glow = exp(-max(far - core * min(big, 1.0), 0.0) / (uGlow * (1.0 + big * 0.35) * (1.0 + head * 0.8 / (1.0 + big) + pulse * 0.5))) * (1.0 - smoothstep(room * 0.55, room, far));
      vec3 color = mix(vec3(1.0, 0.0, 0.0), vec3(1.0, 0.62, 0.55), line * clamp(1.0 - far / max(core, 0.1), 0.0, 1.0) * (0.65 + head) / (1.0 + big * 0.3));
      float alpha = clamp(line + glow * (0.5 + head * 0.35 + pulse * 0.3), 0.0, 1.0) * uStrength * (0.4 + 0.6 * taper);
      // Through the middle of the page it's a little softer, to leave the screen calm
      alpha *= 1.0 - uDim * (smoothstep(uFade.x, uFade.y, s) - smoothstep(uFade.z, uFade.w, s));
      gl_FragColor = vec4(color * alpha, alpha);
    }`,
}

// Sparks that fly off the tip, and a bright spot on the tip itself (the first one)
const SPARK = {
  vertexShader: `
    ${BEND}
    uniform vec2 uHead;
    uniform float uPixels, uAlive, uBurst;
    attribute vec3 aSpark; // direction, how far it flies, when it starts
    varying float vFade;
    void main() {
      float age = fract(uTime * 0.9 + aSpark.z);
      float far = aSpark.y * (1.0 - (1.0 - age) * (1.0 - age)) * (1.0 + uBurst * 2.5);
      vec2 p = uHead + vec2(cos(aSpark.x), sin(aSpark.x)) * far + vec2(0.0, age * age * 26.0);
      bool head = aSpark.y == 0.0;
      if (head) p = uHead;
      vFade = head ? 1.0 : (1.0 - age) * max(uAlive, uBurst);
      gl_PointSize = (head ? 46.0 + sin(uTime * 4.0) * 6.0 + uBurst * 90.0 : 9.0 * (1.0 - age * 0.6)) * uScale * uPixels;
      gl_Position = onScreen(p);
    }`,
  fragmentShader: `
    varying float vFade;
    void main() {
      float far = length(gl_PointCoord * 2.0 - 1.0);
      float hot = 1.0 - smoothstep(0.0, 0.35, far);
      float alpha = clamp(hot + pow(max(1.0 - far, 0.0), 2.0) * 0.7, 0.0, 1.0) * vFade;
      gl_FragColor = vec4(mix(vec3(1.0, 0.0, 0.0), vec3(1.0, 0.75, 0.7), hot) * alpha, alpha);
    }`,
}

const mix = THREE.MathUtils.lerp
const clamp = (x) => Math.min(1, Math.max(0, x))
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))

// A smooth line through places that each have a direction: [x, y, dx, dy]. The longer the direction,
// the wider the swing. It runs on in the same direction at every place, so there are no kinks.
function swoosh(places, steps) {
  const out = []
  for (let k = 0; k < places.length - 1; k++) {
    const [x0, y0, ax, ay] = places[k]
    const [x1, y1, bx, by] = places[k + 1]
    for (let i = k ? 1 : 0; i <= steps; i++) {
      const t = i / steps
      const a = (1 - t) ** 3
      const b = 3 * (1 - t) ** 2 * t
      const c = 3 * (1 - t) * t * t
      const d = t ** 3
      out.push([a * x0 + b * (x0 + ax) + c * (x1 - bx) + d * x1, a * y0 + b * (y0 + ay) + c * (y1 - by) + d * y1])
    }
  }
  return out
}

// Cuts a line into n pieces of equal length
function spaced(points, n) {
  const at = [0]
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  const length = at[at.length - 1]
  let k = 0
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = (length * i) / n
    while (k < points.length - 2 && at[k + 1] < s) k++
    const f = clamp((s - at[k]) / (at[k + 1] - at[k] || 1))
    return { x: mix(points[k][0], points[k + 1][0], f), y: mix(points[k][1], points[k + 1][1], f), s }
  })
}

// Rounds off every bend, by letting each point lean towards its neighbours. The ends stay where they
// are and keep their direction.
function ease(line, wide) {
  const n = line.length - 1
  const reach = Math.min(n, Math.ceil((wide * 2.5) / (line[1].s || 1)))
  const weight = Array.from({ length: reach + 1 }, (_, k) => Math.exp(-0.5 * ((k * line[1].s) / wide) ** 2))
  const total = weight.reduce((sum, v, k) => sum + (k ? 2 * v : v), 0)
  const get = (i, key) => (i < 0 ? 2 * line[0][key] - line[-i][key] : i > n ? 2 * line[n][key] - line[2 * n - i][key] : line[i][key])
  let s = 0
  let last = line[0]
  return line.map((_, i) => {
    let x = 0
    let y = 0
    for (let k = -reach; k <= reach; k++) {
      const v = weight[Math.abs(k)] / total
      x += get(i + k, 'x') * v
      y += get(i + k, 'y') * v
    }
    s += i ? Math.hypot(x - last.x, y - last.y) : 0
    last = { x, y, s }
    return last
  })
}

// The pieces of a line, as the graphics card wants them
function pieces(count) {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  for (const [name, size] of [['aEnds', 4], ['aNormals', 4], ['aAlong', 2]]) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage))
  g.instanceCount = count
  return g
}
// Writes a line into the pieces, starting at piece "first" and "from" far along the whole line
function write(g, line, first, from) {
  const { aEnds, aNormals, aAlong } = g.attributes
  const across = (i) => {
    const a = line[Math.max(i - 2, 0)]
    const b = line[Math.min(i + 2, line.length - 1)]
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return [-(b.y - a.y) / d, (b.x - a.x) / d]
  }
  let n = across(0)
  for (let i = 0; i < line.length - 1; i++) {
    const m = across(i + 1)
    const k = first + i
    aEnds.array.set([line[i].x, line[i].y, line[i + 1].x, line[i + 1].y], k * 4)
    aNormals.array.set([n[0], n[1], m[0], m[1]], k * 4)
    aAlong.array.set([from + line[i].s, from + line[i + 1].s], k * 2)
    n = m
  }
  aEnds.needsUpdate = aNormals.needsUpdate = aAlong.needsUpdate = true
}

export function createRedLine(calm) {
  const scene = new THREE.Scene()
  const camera = new THREE.Camera()
  const shared = {
    uSize: { value: new THREE.Vector2(1, 1) },
    uMouse: { value: new THREE.Vector2(-999, -999) },
    uTop: { value: 0 },
    uTime: { value: 0 },
    uPush: { value: 0 },
    uScale: { value: 1 },
    uPixels: { value: 1 },
    uHead: { value: new THREE.Vector2() },
    uAlive: { value: 1 },
    uBurst: { value: 0 },
    uSwellA: { value: new THREE.Vector3(0, 1, 2) },
    uSwellB: { value: new THREE.Vector3(0, 1, 2) },
  }
  const tip_ = { value: 0 }
  const length_ = { value: 1 }
  const fade_ = { value: new THREE.Vector4(0, 1, 2, 3) }
  const blend = {
    side: THREE.DoubleSide, // the pieces are mirrored on their way to the screen
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  }
  const material = (s, extra) => {
    const own = { uCore: { value: s.core }, uGlow: { value: s.glow }, uReach: { value: s.reach }, uStrength: { value: s.strength }, uDim: { value: s.dim ?? 0 }, uWide: { value: s.wide ?? 0 }, uSway: { value: s.sway ?? 1 }, uFade: fade_, uOffset: { value: s.offset }, uSpeed: { value: s.speed }, uShift: { value: new THREE.Vector2() } }
    return { ...s, own, material: new THREE.ShaderMaterial({ ...LINE, ...blend, uniforms: { ...shared, ...own, ...extra } }) }
  }
  const add = (object) => {
    object.frustumCulled = false
    scene.add(object)
    return object
  }

  // The thick line and two thin strands
  const strands = [
    { core: 3.4, glow: 11, reach: 46, strength: 1, offset: 0, speed: 0, dim: 0.25, wide: 3 },
    { core: 0.9, glow: 3, reach: 12, strength: 0.75, offset: 1, speed: -1.7, dim: 0.3, wide: 0.5 },
    { core: 0.7, glow: 2.5, reach: 10, strength: 0.55, offset: 3.6, speed: 1.3, dim: 0.3, wide: 0.5 },
  ].map((s) => material(s, { uTip: tip_, uLength: length_, uTaper: { value: 1 } }))
  const meshes = strands.map((s) => add(new THREE.Mesh(new THREE.BufferGeometry(), s.material)))

  // Once plugged in, the current runs round the ring of the logo
  const ringTip = { value: 0 }
  const ringLength = { value: 1 }
  const ring = material({ core: 1.6, glow: 13, reach: 50, strength: 0.9, offset: 0, speed: 0, sway: 0 }, { uTip: ringTip, uLength: ringLength, uTaper: { value: 0 } })
  const halo = add(new THREE.Mesh(pieces(120), ring.material))
  halo.visible = false

  const spark = new THREE.BufferGeometry()
  const dice = (n) => { const s = Math.sin(n * 91.7) * 43758.5453; return s - Math.floor(s) }
  spark.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((SPARKS + 1) * 3), 3))
  spark.setAttribute('aSpark', new THREE.Float32BufferAttribute(Array.from({ length: SPARKS + 1 }, (_, i) => (i ? [dice(i) * 6.283, 12 + dice(i + 0.3) ** 2 * 60, dice(i + 0.7)] : [0, 0, 0])).flat(), 3))
  add(new THREE.Points(spark, new THREE.ShaderMaterial({ ...SPARK, ...blend, uniforms: { ...shared, uOffset: { value: 0 }, uSpeed: { value: 0 }, uLength: length_, uShift: { value: new THREE.Vector2() } } })))

  // An unseen button on the end of the line, to take hold of it
  const plug = document.createElement('button')
  plug.type = 'button'
  plug.className = 'plug'
  plug.lang = 'nl'
  plug.hidden = true
  plug.setAttribute('aria-label', 'De rode lijn aan het logo koppelen of loshalen')
  document.body.append(plug)

  let page = null // sizes of the page, see resize
  let line = [] // the whole line, in pieces of about equal length
  let tip = calm ? Infinity : 0
  let push = 0
  let attached = true
  let was = false // plugged in during the last picture
  let charge = 0
  let burst = 0
  let hold = null // where the mouse is while it holds the end
  let loose = [0, 0] // where you left the end, measured from the plug
  const at = new THREE.Vector2()
  const speed = new THREE.Vector2()
  let started = false

  const take = (x, y) => { hold = { x, y } }
  plug.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    plug.setPointerCapture(e.pointerId)
    take(e.clientX, e.clientY)
  })
  plug.addEventListener('pointermove', (e) => { if (hold) take(e.clientX, e.clientY) })
  const letGo = () => {
    if (!hold) return
    attached = pull(hold.x, hold.y - shared.uTop.value).near
    if (!attached) loose = [at.x - socket.x, at.y - socket.y]
    hold = null
  }
  plug.addEventListener('pointerup', letGo)
  plug.addEventListener('pointercancel', letGo)
  // With the keyboard: Enter plugs in and out
  plug.addEventListener('click', (e) => {
    if (e.detail) return
    attached = !attached
    if (!attached) loose = [-page.magnet * 1.6, page.magnet * 0.3]
  })

  const socket = new THREE.Vector2() // where it plugs into the logo
  // Where the end wants to be while you hold it: close to the logo the magnet takes over
  function pull(x, y) {
    const d = Math.hypot(x - socket.x, y - socket.y)
    const grip = smooth(1 - d / page.magnet) ** 0.5
    return { x: mix(x, socket.x, grip), y: mix(y, socket.y, grip), near: d < page.magnet * 0.75 }
  }

  // The end: from beside the sentence, one wide swing to the left and into the ring from the side
  function tail() {
    const { w, from, middle } = page
    const [ax, ay, adx, ady] = from
    // Pulled loose, it becomes one easy curve towards your hand
    const away = smooth(Math.hypot(at.x - socket.x, at.y - socket.y) / (page.magnet * 2.5))
    const bx = mix(w * 0.09, (ax + at.x) / 2 - w * 0.1, away)
    const by = mix(middle, (ay + at.y) / 2 + w * 0.03, away)
    const reach = Math.max(60, (socket.x - w * 0.09) * 0.75)
    const through = [mix(0, (at.x - ax) * 0.22, away), mix(Math.max(80, (middle - ay) * 0.75), (at.y - ay) * 0.22, away)]
    const into = [mix(reach, (at.x - bx) * 0.4, away), mix(0, (at.y - by) * 0.4, away)]
    page.bend = [bx, by]
    return swoosh([[ax, ay, adx, ady], [bx, by, ...through], [at.x, at.y, ...into]], 160)
  }

  // How far along the line it comes closest to a place
  function nearest([x, y]) {
    let best = line[0]
    let d = Infinity
    for (const p of line) {
      const far = (p.x - x) ** 2 + (p.y - y) ** 2
      if (far < d) { d = far; best = p }
    }
    return best.s
  }

  // The whole line: the swooshes and the end, rounded off, with where it fades and where it swells
  function shape() {
    const { w, h, wide, count, marks } = page
    line = ease(spaced(wide.concat(tail().slice(1)), count), Math.max(45, w * 0.075))
    write(meshes[0].geometry, line, 0, 0)
    const total = line[count].s
    length_.value = total
    const [right, left, above, beside] = marks.map(nearest)
    const low = nearest(page.bend)
    // Fades out after the first swing and is back once it has passed the sentence
    fade_.value.set(right * 0.8, mix(right, left, 0.3), mix(above, beside, 0.4), beside + h * 0.25)
    shared.uSwellA.value.set(right, left, mix(above, beside, 0.3))
    shared.uSwellB.value.set(beside, low, total - 60)
  }

  return {
    scene,
    camera,
    pointer: { x: -999, y: -999, active: false },
    charge: 0, // how much power the logo gets from the line
    // w, h: the screen. start: bottom of the heading above the icons. top, bottom: where the big sentence
    // is, and logo: the middle of the ring and its size, all measured from the top of the section below.
    // release: the scroll position where the icons screen starts to move up.
    resize({ w, h, start, top, bottom, logo, release, pixelRatio }) {
      const first = Math.max(start + h * 0.015, h * 0.2)
      const down = (f) => first + (h - first) * f
      const high = bottom - top // of the sentence
      const from = [w * 0.9, h + top + high * 0.8, 0, Math.max(high * 0.42, h * 0.14)]
      const middle = (h + bottom + h + logo.y) / 2 + high * 0.04
      const places = [
        [w * 0.28, first, w * 0.34, 0],
        [w * 0.92, down(0.25), 0, (h - first) * 0.28],
        [w * 0.08, down(0.74), 0, (h - first) * 0.3],
        [w * 0.5, h + top - h * 0.015, w * 0.3, h * 0.004],
        from,
      ]
      const scale = Math.min(1, Math.max(0.6, w / 1200))
      page = { w, h, from, middle, release, magnet: Math.max(90, logo.r * 1.6), r: logo.r, wide: swoosh(places, 120), marks: places.slice(1) }
      socket.set(logo.x - logo.r, h + logo.y)
      at.copy(socket)
      const rough = page.wide.concat(tail().slice(1))
      const length = rough.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - rough[i - 1][0], p[1] - rough[i - 1][1]) : 0), 0)
      page.count = Math.ceil(length / STEP)

      const geometry = pieces(page.count)
      for (const m of meshes) {
        m.geometry.dispose()
        m.geometry = geometry
      }
      shape()
      const circle = Array.from({ length: 121 }, (_, i) => {
        const a = Math.PI + (i / 120) * Math.PI * 2
        return { x: Math.cos(a) * logo.r, y: Math.sin(a) * logo.r, s: (i / 120) * Math.PI * 2 * logo.r }
      })
      write(halo.geometry, circle, 0, 0)
      ringLength.value = Math.PI * 2 * logo.r

      shared.uSize.value.set(w, h)
      shared.uPixels.value = pixelRatio
      shared.uScale.value = scale
      for (const s of [...strands, ring]) {
        s.own.uCore.value = s.core * scale
        s.own.uGlow.value = s.glow * scale
        s.own.uReach.value = s.reach * scale
      }
      started = false
    },
    // top: where the icons screen is in the window. shown: whether the heading is there yet.
    // ring: where the ring of the logo is in the window right now
    update(dt, { scroll, top, shown, logo }) {
      if (!page || (!shown && !tip)) {
        plug.hidden = true
        return false
      }
      const { h, release } = page
      shared.uTop.value = top
      // Exactly on the left side of the circle
      socket.set(logo.x - logo.r, logo.y - top)
      if (!started) {
        at.copy(socket)
        speed.set(0, 0)
        started = true
      }

      // The end is on a spring: it follows your hand or snaps to the logo
      const total_ = length_.value
      const plugged = tip > total_ - 8
      if (!plugged) at.copy(socket)
      else {
        const goal = hold ? pull(hold.x, hold.y - top) : attached ? socket : { x: socket.x + loose[0], y: socket.y + loose[1] + Math.sin(shared.uTime.value * 1.6) * 7 }
        for (let n = 0; n < 4; n++) {
          const step = dt / 4
          speed.x += ((goal.x - at.x) * 190 - speed.x * 17) * step
          speed.y += ((goal.y - at.y) * 190 - speed.y * 17) * step
          at.addScaledVector(speed, step)
        }
      }
      shape()

      // How far it's drawn: its tip keeps a place low in the window while you scroll
      let want = 0
      if (calm) want = length_.value
      else if (shown) {
        const since = scroll - release
        const y = since < 0 ? mix(h * 0.4, h * 0.9, clamp((since + h) / h)) : h * 0.9 + since - Math.min(h * 0.2, since * 0.3)
        const spot = y >= socket.y - 6 ? null : line.find((p) => p.y >= y)
        want = spot ? spot.s : length_.value
      }
      if (!calm) shared.uTime.value += dt
      // Glides after the scroll; gone at once when the icons are
      tip = calm || !shown ? want : plugged && want > total_ - 8 ? length_.value : tip + (Math.min(want, length_.value) - tip) * (1 - Math.exp(-3.2 * dt))
      if (tip < 1) {
        plug.hidden = true
        return false
      }
      tip_.value = tip

      // Plugged in or not
      const done = tip > length_.value - 8
      const on = done && attached && !hold && at.distanceTo(socket) < 14
      if (on && !was) burst = 1
      was = on
      burst *= Math.exp(-3.5 * dt)
      charge = calm ? (done ? 1 : 0) : clamp(charge + (on ? dt * 1.3 : -dt * 3))
      shared.uBurst.value = calm ? 0 : burst
      this.charge = charge * 0.35 + burst * 0.8
      halo.visible = charge > 0.01
      ring.own.uShift.value.set(logo.x, logo.y - top)
      ringTip.value = ringLength.value * smooth(charge)

      const last = line[line.length - 1]
      const head = done ? last : line.find((p) => p.s >= tip) ?? last
      shared.uHead.value.set(head.x, head.y)
      shared.uAlive.value = calm ? 0 : on ? 0.15 : 1

      // The button sits on the end
      plug.hidden = !done || calm || head.y + top < -40 || head.y + top > h + 40
      if (!plug.hidden) plug.style.translate = `${head.x}px ${head.y + top}px`
      plug.classList.toggle('held', !!hold)
      plug.classList.toggle('loose', !on && !hold)

      // The rest of the line makes way for the mouse, but not the end you want to take hold of
      const p = this.pointer
      const free = p.active && !calm && !hold && Math.hypot(p.x - head.x, p.y - top - head.y) > 130
      push += ((free ? 1 : 0) - push) * (1 - Math.exp(-4 * dt))
      shared.uPush.value = push
      if (p.active) shared.uMouse.value.set(p.x, p.y)
      return true
    },
  }
}
