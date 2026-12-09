import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { createCluster } from './cluster.js'
import { createRibbon } from './ribbon.js'
import { createFinale } from './finale.js'
import { createStudio } from './studio.js'

gsap.registerPlugin(ScrollTrigger)

const root = document.documentElement
const canvas = document.querySelector('#stage')
const el = {
  hero: document.querySelector('#hero'),
  ribbon: document.querySelector('#ribbon'),
  finale: document.querySelector('#finale'),
  pin: document.querySelector('.pin'),
}
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
if (calm) root.classList.add('still')

start().catch((error) => {
  console.warn('Showing the page without 3D:', error)
  root.classList.add('still', 'no-webgl')
  ScrollTrigger.getAll().forEach((t) => t.kill())
  gsap.set('.caption', { clearProps: 'all' })
})

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.autoClear = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.setScissorTest(true)

  const loader = new GLTFLoader()
  const load = async (name) => {
    const { scene } = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`)
    let found
    scene.traverse((o) => { if (o.isMesh) found ??= o })
    return found
  }
  const [light, full] = await Promise.all([load('loop-light'), load('loop')])

  const pmrem = new THREE.PMREMGenerator(renderer)
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()

  const cluster = createCluster(light.geometry, createStudio(renderer), calm)
  const ribbon = createRibbon()
  const finale = createFinale(full, environment, calm)

  setUpScroll(ribbon, finale)
  setUpPointer(cluster)

  // ---- Sizes ----
  // Sharpness steps. If the page stutters we drop the shadows, then move right.
  const SHARPNESS = [1, 0.8, 0.65]
  let level = 0
  let shadows = true
  let W = 0
  let H = 0
  let dirty = true

  function resize() {
    W = canvas.clientWidth
    H = canvas.clientHeight
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * SHARPNESS[level])
    renderer.setSize(W, H, false)
    cluster.resize(el.hero.clientWidth, el.hero.clientHeight)
    ribbon.resize(el.ribbon.clientWidth, el.ribbon.clientHeight)
    finale.resize(el.pin.clientWidth, calm ? H : el.pin.clientHeight)
    dirty = true
  }
  new ResizeObserver(resize).observe(document.body)
  addEventListener('resize', resize)
  resize()
  document.fonts?.ready.then(() => { resize(); ScrollTrigger.refresh() })

  // Draws one scene inside the part of the window its section occupies
  function draw(view, rect, clip) {
    const bottom = H - rect.top - rect.height
    renderer.setViewport(0, bottom, W, rect.height)
    const top = Math.max(0, clip.top)
    const low = Math.min(H, clip.bottom)
    renderer.setScissor(0, H - low, W, Math.max(0, low - top))
    renderer.render(view.scene, view.camera)
  }
  const visible = (r) => r.bottom > 0 && r.top < H

  // ---- Keep it smooth on slower computers ----
  let frames = 0
  let total = 0
  function watchSpeed(ms) {
    if (ms > 100) return // tab was hidden or page was loading
    frames++
    total += ms
    if (frames < 60) return
    const average = total / frames
    frames = total = 0
    if (average < 22) return
    if (shadows) {
      shadows = false
      cluster.setShadows(false)
    } else if (level < SHARPNESS.length - 1) {
      level++
      resize()
    } else if (cluster.count > 8) cluster.setCount(cluster.count - 4)
  }

  let last = performance.now()
  let lastScroll = -1
  let lastProgress = -1
  const warmUp = last + 2500
  function frame(now) {
    requestAnimationFrame(frame)
    const ms = now - last
    last = now
    const dt = Math.min(ms / 1000, 0.05)

    const hero = el.hero.getBoundingClientRect()
    const rib = el.ribbon.getBoundingClientRect()
    const fin = el.finale.getBoundingClientRect()
    const seeHero = visible(hero)
    const seeFinale = visible(fin)
    const seeRibbon = visible(rib)
    const moved = scrollY !== lastScroll || ribbon.progress !== lastProgress
    // Nothing changed? Then draw nothing, which saves battery
    if (!dirty && !moved && !seeHero && (!seeFinale || calm)) return
    dirty = false
    lastScroll = scrollY
    lastProgress = ribbon.progress
    if (now > warmUp && (seeHero || seeFinale)) watchSpeed(ms)

    renderer.setScissor(0, 0, W, H)
    renderer.clear()
    if (seeHero) {
      cluster.update(dt)
      draw(cluster, hero, hero)
    }
    if (seeRibbon) {
      ribbon.update(rib.top, W, H)
      draw(ribbon, { top: 0, height: H }, rib)
    }
    if (seeFinale) {
      finale.update(dt)
      const pin = el.pin.getBoundingClientRect()
      draw(finale, calm ? { top: pin.top, height: H } : pin, fin)
    }
  }
  requestAnimationFrame(frame)
  if (import.meta.env.DEV) window.__site = { renderer, cluster, ribbon, finale, get level() { return level } }
}

function setUpScroll(ribbon, finale) {
  const pose = finale.pose
  if (calm) {
    ribbon.progress = 1
    Object.assign(pose, { x: 0, y: 0.2, scale: 0.8, ry: 0.4 })
    return
  }

  gsap.to(ribbon, {
    progress: 1,
    ease: 'none',
    scrollTrigger: { trigger: el.ribbon, start: 'top 75%', end: 'bottom 75%', scrub: 0.5 },
  })

  // The finale is one timeline, and scrolling moves the playhead back and forth
  Object.assign(pose, { x: 0.34, y: 0.05, scale: 0.9, rx: 0.3, ry: -0.8, rz: 0 })
  const [one, two, three] = document.querySelectorAll('.caption')
  const show = { opacity: 1, duration: 0.35, ease: 'power1.inOut' }
  const hide = { opacity: 0, duration: 0.35, ease: 'power1.inOut' }
  gsap
    .timeline({
      defaults: { ease: 'sine.inOut' },
      scrollTrigger: { trigger: el.finale, start: 'top 60%', end: 'bottom bottom', scrub: 0.5 },
    })
    .to(one, show, 0.35)
    .to(pose, { ry: 0.6, duration: 1 }, 0)
    .to(one, hide, 1.15)
    .to(pose, { x: -0.36, y: 0, ry: 3.2, rx: -0.5, rz: 0.9, scale: 1.1, duration: 1.4 }, 1)
    .to(two, show, 2)
    .to(two, hide, 2.95)
    .to(pose, { x: 0.28, y: 0, ry: 6.6, rx: 0.15, rz: 0, scale: 1.45, duration: 1.4 }, 2.8)
    .to(three, show, 3.75)
    .to({}, { duration: 0.4 }, 4.2)
}

function setUpPointer(cluster) {
  const p = cluster.pointer
  const move = (x, y) => {
    const r = el.hero.getBoundingClientRect()
    if (!p.active) p.fresh = true
    p.x = ((x - r.left) / r.width) * 2 - 1
    p.y = 1 - ((y - r.top) / r.height) * 2
    p.active = y < r.bottom
  }
  const stop = () => { p.active = false }
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') move(e.clientX, e.clientY) }, { passive: true })
  root.addEventListener('pointerleave', stop)
  const touch = (e) => move(e.touches[0].clientX, e.touches[0].clientY)
  addEventListener('touchstart', touch, { passive: true })
  addEventListener('touchmove', touch, { passive: true })
  addEventListener('touchend', stop, { passive: true })
  addEventListener('touchcancel', stop, { passive: true })
}
