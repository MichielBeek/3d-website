// The opening: a 3D logo built from blocks. Blocks slide in and out by themselves, move away from
// the mouse and burst apart when you click. Scrolling flies the camera through the diamond.
import * as THREE from 'three'
import { glowTexture } from './film.js'

const EMBLEM = 1.4 // the emblem is drawn this much bigger than in the flat logo
const LIFT = 0.35 // and this much higher, to keep some air above the letters
const MIDDLE = 0.95 // moves the whole logo to the middle of the screen
const WIDTH = 7.86
const HEIGHT = 5.6
const STIFF = 120 // the springs that pull the blocks back in place
const DAMP = 13
const BURST = 0.8 // seconds that the blocks stay apart after a click

const clamp = (x) => Math.min(1, Math.max(0, x))
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
// Always the same "random" numbers
const chance = (i, n) => { const s = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return s - Math.floor(s) }

// Glossy red with light leaking out of the sides and along the edges
function blockMaterial() {
  const heat = { value: 0 }
  const m = new THREE.MeshPhysicalMaterial({ color: '#a80000', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uHeat = heat
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShape;\nvarying float vSide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShape = position;\nvSide = 1.0 - abs(normal.z);')
      // Slightly rounded faces, so every block catches the light in its own way
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = normalize(objectNormal + vec3(position.xy * 1.5 * step(0.5, abs(objectNormal.z)), 0.0));')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShape;\nvarying float vSide;\nuniform float uHeat;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float leak = smoothstep(0.75, 1.0, vSide) * exp(-vShape.z * vShape.z * 90.0);
        float edge = 4.0 * vSide * (1.0 - vSide);
        float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
        vec3 hot = mix(vec3(1.0, 0.0, 0.0), vec3(1.0, 0.42, 0.3), saturate(uHeat * 0.8));
        totalEmissiveRadiance += hot * (leak * (0.35 + uHeat * 1.5) + edge * (0.22 + uHeat * 0.7) + rim * (0.2 + uHeat * 0.6));`)
  }
  m.heat = heat
  return m
}

export function createLogo(gltf, environment, pin, calm) {
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.9
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 80)

  const key = new THREE.DirectionalLight('#ffffff', 1.7)
  key.position.set(-4, 6, 8)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 4, bottom: -4, near: 1, far: 22 })
  key.shadow.normalBias = 0.02
  key.shadow.radius = 4
  const rim = new THREE.DirectionalLight('#ff0000', 5)
  rim.position.set(6, 2, -5)
  const lamp = new THREE.PointLight('#ff1808', 8, 7) // the light inside the emblem, shining on the letters
  scene.add(key, rim, lamp)

  const logo = new THREE.Group()
  logo.position.y = MIDDLE
  const emblem = new THREE.Group()
  emblem.position.y = LIFT
  emblem.scale.setScalar(EMBLEM)
  const words = new THREE.Group()
  logo.add(emblem, words)
  scene.add(logo)
  lamp.position.set(0, MIDDLE + LIFT - 0.4, 1.2)

  // ---- Blocks and letters, each on its own springs ----
  const spring = (mesh) => ({ mesh, home: mesh.position.clone(), pos: mesh.position.clone(), vel: new THREE.Vector3(), rot: new THREE.Vector3(), spin: new THREE.Vector3(), wantPos: new THREE.Vector3(), wantRot: new THREE.Vector3(), heat: 0, near: 0 })
  const blocks = []
  const letters = []
  const tag = []
  let core
  gltf.scene.updateMatrixWorld(true)
  const meshes = []
  gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o) })
  for (const o of meshes) {
    o.castShadow = o.receiveShadow = true
    if (o.name.startsWith('Block')) {
      o.material = blockMaterial()
      const b = spring(o)
      const i = blocks.length
      b.angle = Math.atan2(b.home.y, b.home.x)
      b.out = new THREE.Vector3(Math.cos(b.angle), Math.sin(b.angle), 0)
      b.inner = o.userData.inner === 1
      b.side = b.inner ? 1 : 0.35 // how much it moves towards you instead of outwards
      b.far = new THREE.Vector3().copy(b.out).multiplyScalar(0.4 + chance(i, 1) * 0.7).setZ((chance(i, 2) - 0.35) * 2.4)
      b.tumble = new THREE.Vector3(chance(i, 3) - 0.5, chance(i, 4) - 0.5, chance(i, 5) - 0.5).multiplyScalar(4)
      b.beat = 0.45 + chance(i, 6) * 0.5
      b.phase = chance(i, 7) * 6.28
      b.late = chance(i, 8) * 0.35
      blocks.push(b)
      emblem.add(o)
    } else if (o.name === 'Core') {
      core = o
      o.castShadow = false
      // White-hot in the middle of the ring, deep red towards the rims
      o.material = new THREE.ShaderMaterial({
        transparent: true,
        uniforms: { uPower: { value: 1 }, uTime: { value: 0 }, opacity: { value: 1 } },
        vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vP; uniform float uPower, uTime, opacity;
          void main() {
            float a = atan(vP.y, vP.x);
            float band = exp(-pow((length(vP.xy) - 0.78 + 0.02 * sin(a * 4.0 - uTime * 1.4)) / 0.15, 2.0));
            float hot = band * (0.75 + 0.25 * sin(a * 2.0 - uTime * 1.1)) * uPower;
            gl_FragColor = vec4(vec3(1.0, 0.02, 0.0) * (0.45 + 0.55 * hot) + vec3(0.0, 0.85, 0.72) * smoothstep(0.35, 1.25, hot), opacity * smoothstep(1.02, 0.85, length(vP.xy)));
            #include <colorspace_fragment>
          }`,
      })
      emblem.add(o)
    } else {
      const l = spring(o)
      const word = o.name.startsWith('Letter')
      o.material = word
        ? new THREE.MeshPhysicalMaterial({ color: '#f4f2f2', roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.1, emissive: '#ff0000', emissiveIntensity: 0 })
        : new THREE.MeshStandardMaterial({ color: '#ff0000', roughness: 0.4, emissive: '#ff0000', emissiveIntensity: 0.45 })
      l.turned = 0
      ;(word ? letters : tag).push(l)
      words.add(o)
    }
  }
  const byX = (a, b) => a.home.x - b.home.x
  letters.sort(byX)
  tag.sort(byX)
  // The four pieces lie over each other like a twisted ribbon: the head of a piece is a bit higher than its tail
  for (let p = 0; p < 4; p++) {
    const own = blocks.filter((b) => b.mesh.userData.piece === p)
    const mid = own.reduce((v, b) => v.add(b.home), new THREE.Vector3())
    const a0 = Math.atan2(mid.y, mid.x)
    for (const b of own) {
      const d = Math.atan2(Math.sin(b.angle - a0), Math.cos(b.angle - a0))
      b.home.z = -d * 0.07
    }
  }

  // ---- Glow and sparks ----
  const texture = glowTexture()
  const add = { map: texture, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial(add))
  halo.position.set(0, MIDDLE + LIFT, -0.8)
  scene.add(halo)
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96), new THREE.MeshBasicMaterial({ color: '#ff3020', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }))
  wave.position.copy(halo.position).setZ(0)
  scene.add(wave)
  const N = 320
  const dust = new Float32Array(N * 3)
  for (let i = 0; i < N; i++) dust.set([(chance(i, 11) - 0.5) * 14, (chance(i, 12) - 0.5) * 8, 4 - chance(i, 13) * 28], i * 3)
  const sparks = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dust, 3)),
    new THREE.PointsMaterial({ ...add, size: 0.16 }),
  )
  sparks.frustumCulled = false
  scene.add(sparks)

  // ---- Markers: numbers on the blocks near the mouse, joined by thin lines ----
  const MARKS = 4
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'marks')
  svg.setAttribute('aria-hidden', 'true')
  const line = svg.appendChild(document.createElementNS(ns, 'path'))
  const marks = Array.from({ length: MARKS }, () => {
    const g = svg.appendChild(document.createElementNS(ns, 'g'))
    const cross = g.appendChild(document.createElementNS(ns, 'path'))
    cross.setAttribute('d', 'M-6 0H6M0 -6V6')
    const label = g.appendChild(document.createElementNS(ns, 'text'))
    label.setAttribute('x', 11)
    label.setAttribute('y', -6)
    return { g, label, block: null }
  })
  pin.append(svg)

  const pointer = { x: 0, y: 0, active: false }
  const aim = new THREE.Vector3(99, 99, 0)
  const p = new THREE.Vector3()
  const turned = new THREE.Quaternion()
  let W = 1
  let H = 1
  let home = 14
  let time = 0
  let spin = -0.5 // how far the emblem has turned
  let hold = 0 // 1 while the mouse is on the logo: it then turns to face you
  let hit = calm ? -99 : -0.1 // when the last click was; starts with a burst that comes together
  let waveAt = -99
  let tossed = -99 // when the letters were last thrown up
  let power = 0
  let look = 0
  let lookY = 0
  let pick = 0
  let marked = 0
  let overEmblem = false
  let overLetter = -1
  const waveFrom = new THREE.Vector3().copy(halo.position)

  // Where the mouse is on the plane of the logo
  function findAim() {
    p.set(pointer.x, pointer.y, 0.5).unproject(camera).sub(camera.position)
    aim.copy(camera.position).addScaledVector(p, -camera.position.z / p.z)
  }
  function findHover() {
    overEmblem = false
    overLetter = -1
    if (!pointer.active) return
    findAim()
    overEmblem = Math.hypot(aim.x, aim.y - MIDDLE - LIFT) < 1.06 * EMBLEM * 1.12
    const y = aim.y - MIDDLE
    // The nearest letter, also between the letters and on the line below
    if (y < -1.35 && y > -3.5 && Math.abs(aim.x) < 4.1) {
      const gap = (l) => Math.abs(aim.x - l.home.x)
      overLetter = letters.reduce((best, l, i) => (gap(l) < gap(letters[best]) ? i : best), 0)
    }
  }

  function move(s, dt, stiff = STIFF, damp = DAMP) {
    for (const [x, v, want] of [[s.pos, s.vel, s.wantPos], [s.rot, s.spin, s.wantRot]]) {
      v.x += ((want.x - x.x) * stiff - v.x * damp) * dt
      v.y += ((want.y - x.y) * stiff - v.y * damp) * dt
      v.z += ((want.z - x.z) * stiff - v.z * damp) * dt
      x.addScaledVector(v, dt)
    }
    s.mesh.position.copy(s.pos)
    s.mesh.rotation.set(s.rot.x, s.rot.y, s.rot.z)
  }

  // Letters near the mouse come up to it and turn their face to it
  function lean(l, much) {
    const dx = aim.x - l.home.x
    const dy = aim.y - MIDDLE - l.home.y
    l.near = pointer.active ? Math.exp(-((dx / 1.5) ** 2) - (dy / 1.3) ** 2) * much : 0
    l.wantPos.x += dx * l.near * 0.35
    l.wantPos.y += dy * l.near * 0.4
    l.wantPos.z += l.near * 0.95
    l.wantRot.x -= dy * l.near * 0.7
    l.wantRot.y += dx * l.near * 0.7
  }

  function place(s) {
    s.pos.copy(s.wantPos)
    s.rot.copy(s.wantRot)
  }
  // At the start everything is scattered, and comes together
  if (!calm) {
    for (const b of blocks) b.pos.addScaledVector(b.far, 2.4)
    letters.concat(tag).forEach((l) => l.pos.add(p.set(0, -2.5, 3)))
  }

  function updateMarks(dt, dive) {
    marked += ((overEmblem && !dive ? 1 : 0) - marked) * (1 - Math.exp(-9 * dt))
    svg.style.opacity = marked.toFixed(3)
    if (marked < 0.01) return
    pick -= dt
    if (overEmblem && pick <= 0) {
      pick = 0.3
      const near = blocks.slice().sort((a, b) => b.near - a.near).slice(0, MARKS)
      // Blocks that were already marked keep their marker
      const fresh = near.filter((b) => !marks.some((m) => m.block === b))
      for (const m of marks) if (!near.includes(m.block)) m.block = fresh.shift() ?? m.block
    }
    let d = ''
    marks.forEach((m, i) => {
      if (!m.block) return
      emblem.localToWorld(p.copy(m.block.pos)).project(camera)
      const x = ((p.x + 1) / 2) * W
      const y = ((1 - p.y) / 2) * H
      m.g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
      m.label.textContent = String(Math.round(blocks.indexOf(m.block) + m.block.heat * 60)).padStart(2, '0')
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    line.setAttribute('d', d ? `${d}Z` : '')
  }

  return {
    scene,
    camera,
    pointer,
    dive: 0, // from 0 (looking at the logo) to 1 (flown through the diamond)
    setShadows(on) {
      key.castShadow = on
    },
    click(x, y) {
      if (calm || this.dive > 0.15) return
      Object.assign(pointer, { x, y, active: true })
      findHover()
      if (overEmblem) {
        hit = time
        waveAt = time
        waveFrom.copy(halo.position)
      } else if (overLetter >= 0) {
        // The whole word is thrown up from where you click, most of all the letter itself
        letters[overLetter].turned += Math.PI * 4
        waveAt = time
        waveFrom.copy(aim)
        tossed = time
        letters.concat(tag).forEach((l, i) => {
          const away = l.home.x - letters[overLetter].home.x
          const force = Math.exp(-Math.abs(away) * 0.35)
          l.vel.z += (26 + chance(i, 21) * 14) * force
          l.vel.y += (8 + chance(i, 22) * 16) * force
          l.vel.x += Math.sign(away) * (5 + chance(i, 23) * 8) * force
          l.spin.x += (chance(i, 24) - 0.5) * 34 * force
          l.spin.z += (chance(i, 25) - 0.5) * 22 * force
        })
      }
    },
    update(dt) {
      const d = this.dive
      time += calm ? 0 : dt
      if (calm) dt = 0
      const steady = 1 - Math.exp(-9 * dt)

      // ---- Camera ----
      const into = smooth(d / 0.45)
      camera.position.set(0, (MIDDLE + LIFT) * into, home - (d * (0.45 + 0.55 * d)) * (home + 3.5))
      camera.updateMatrixWorld()
      findHover()
      if (d > 0.15) {
        overEmblem = false
        overLetter = -1
      }
      // The blocks feel the mouse from a distance
      const reach = Math.hypot(aim.x, aim.y - MIDDLE - LIFT)
      const felt = pointer.active && d <= 0.15 ? 1 - smooth((reach - 2) / 1.6) : 0
      power += (felt - power) * (1 - Math.exp(-9 * dt))
      hold += ((felt > 0.4 || d > 0.02 ? 1 : 0) - hold) * (1 - Math.exp(-3.5 * dt))

      pin.style.cursor = overEmblem || overLetter >= 0 ? 'pointer' : ''

      // ---- The slow turn around the logo ----
      if (!calm) {
        // It passes its narrow side a bit faster. Under the mouse it swings to the nearest flat side.
        spin += dt * 0.3 * (1 + 1.6 * Math.sin(spin) ** 2) * (1 - hold)
        const flat = Math.round(spin / Math.PI) * Math.PI
        spin += (flat - spin) * hold * (1 - Math.exp(-5 * dt))
        look += ((pointer.active ? pointer.x : 0) - look) * steady
        lookY += ((pointer.active ? pointer.y : 0) - lookY) * steady
      }
      const free = 1 - into
      emblem.rotation.set(-lookY * 0.6 * hold * free, spin + look * 0.95 * hold * free, 0)
      logo.rotation.set(-lookY * 0.14 * free, (calm ? 0.2 : Math.sin(time * 0.4) * 0.16 + look * 0.24) * free, 0)
      // The emblem leans over to the mouse
      emblem.position.x = look * 0.3 * free
      emblem.position.y = LIFT + (Math.sin(time * 0.9) * 0.04 + lookY * 0.14) * free
      logo.updateMatrixWorld()

      // ---- Blocks ----
      const since = time - hit
      const apart = smooth((d - 0.45) / 0.45) * 0.6
      let total = 0
      turned.copy(emblem.quaternion).premultiply(logo.quaternion).invert()
      blocks.forEach((b) => {
        // By themselves: a wave runs around the ring, and now and then a block slides out
        const ripple = Math.max(0, Math.sin(b.angle * 2 - time * 1.1 + (b.inner ? 1.3 : 0))) ** 4
        const solo = Math.max(0, Math.sin(time * b.beat + b.phase)) ** 10
        // Near the mouse: blocks come loose, towards you and towards the mouse
        emblem.localToWorld(p.copy(b.home))
        const far = Math.hypot(p.x - aim.x, p.y - aim.y)
        b.near = Math.exp(-((far / 1.15) ** 2))
        const push = b.near * power
        const idle = calm ? 0 : (ripple * 0.13 + solo * 0.22) * (1 - power * 0.6)
        const out = idle + push * 0.34
        const burst = since < BURST + b.late ? (1 - Math.exp(-Math.max(0, since) * 9)) * 1.5 : 0
        const blow = burst + apart
        const front = Math.cos(spin) < 0 ? -1 : 1
        b.wantPos.copy(b.home).addScaledVector(b.out, out * (b.inner ? 0.12 : 0.8))
        b.wantPos.z += out * b.side * (push > 0.1 ? front : b.phase > 3.14 ? 1 : -1)
        b.wantPos.addScaledVector(b.far, blow)
        // Magnet: from the block to the mouse, measured in the emblem's own turned axes
        p.set(aim.x - p.x, aim.y - p.y, 0.9).multiplyScalar(push * 0.5).applyQuaternion(turned)
        b.wantPos.add(p)
        const tilt = push * 0.9 + solo * 0.12
        b.wantRot.set(-b.out.y * tilt * front, b.out.x * tilt * front, 0).addScaledVector(b.tumble, blow * 0.5)
        if (calm) place(b)
        move(b, dt)
        const heat = Math.min(1.4, out * 1.7 + push * 0.4 + burst * 0.9 + apart * 0.5)
        b.heat += (heat - b.heat) * (calm ? 1 : 1 - Math.exp(-10 * dt))
        b.mesh.material.heat.value = b.heat
        total += b.heat
      })
      total /= blocks.length

      // ---- Letters ----
      const sweep = ((time * 0.16) % 1) * 16 - 8 // a shine that runs past every few seconds
      const drop = smooth((d - 0.04) / 0.34)
      const loose = time - tossed < 1.3 // thrown letters hang on slack springs for a moment
      letters.forEach((l, i) => {
        const on = overLetter === i ? 1 : 0
        const shine = calm ? 0 : Math.exp(-((l.home.x - sweep) ** 2) * 1.5)
        l.wantPos.copy(l.home)
        l.wantPos.z += on * 0.45 + shine * 0.14
        l.wantPos.y += on * 0.06 - drop * (2.5 + i % 3)
        l.wantRot.set(on * -0.12, l.turned + on * 0.3 * Math.sin(time * 3), 0)
        lean(l, 1)
        if (calm) place(l)
        move(l, dt, loose ? 34 : 75, loose ? 4.5 : 9)
        l.heat += (on * 0.75 + l.near * 0.25 + shine * 0.16 - l.heat) * (calm ? 1 : 1 - Math.exp(-8 * dt))
        l.mesh.material.emissiveIntensity = l.heat
      })
      tag.forEach((l) => {
        const shine = calm ? 0 : Math.exp(-((l.home.x - sweep + 0.8) ** 2) * 2)
        l.wantPos.copy(l.home)
        l.wantPos.z += shine * 0.2
        l.wantPos.y -= drop * 4
        l.wantRot.set(0, 0, 0)
        lean(l, 0.6)
        if (calm) place(l)
        move(l, dt, loose ? 34 : 60, loose ? 4.5 : 9)
        l.mesh.material.emissiveIntensity = 0.45 + shine * 0.5
      })

      // ---- Light ----
      const pulse = 0.85 + Math.sin(time * 2) * 0.15
      const c = core.material.uniforms
      c.uPower.value = pulse + total * 0.8
      c.uTime.value = time
      c.opacity.value = 1 - smooth((d - 0.6) / 0.2)
      core.visible = c.opacity.value > 0.01
      halo.scale.setScalar(5 + total * 5)
      halo.material.opacity = (0.5 + total * 0.6) * pulse * (1 - smooth((d - 0.6) / 0.25))
      lamp.intensity = (2.5 + total * 14) * pulse
      const w = time - waveAt
      wave.visible = w < 1
      wave.position.copy(waveFrom).setZ(0)
      wave.scale.setScalar(1 + (1 - (1 - w) ** 3) * 5)
      wave.material.opacity = (1 - w) * 0.7
      sparks.position.y = (time * 0.07) % 1
      updateMarks(dt, d > 0.15)
    },
    resize(w, h) {
      W = w
      H = h
      camera.aspect = w / h
      const size = 2 * Math.tan(THREE.MathUtils.degToRad(14))
      home = Math.max(HEIGHT / 0.7 / size, WIDTH / 0.84 / size / camera.aspect)
      camera.updateProjectionMatrix()
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    },
  }
}
