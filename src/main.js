import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { createCluster } from './cluster.js'
import { createRibbon } from './ribbon.js'
import { createFinale } from './finale.js'
import { createOpening } from './opening.js'
import { createStudio } from './studio.js'

gsap.registerPlugin(ScrollTrigger)

const FILM = 216 // the film's last frame, same as in build_finale.py

const root = document.documentElement
const canvas = document.querySelector('#stage')
const el = {
  hero: document.querySelector('#hero'),
  ribbon: document.querySelector('#ribbon'),
  finale: document.querySelector('#finale'),
  pin: document.querySelector('.pin'),
  pile: document.querySelector('#pile'),
}
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
if (calm) root.classList.add('still')

start().catch((error) => {
  console.warn('Showing the page without 3D:', error)
  root.classList.add('still', 'no-webgl')
  ScrollTrigger.getAll().forEach((t) => t.kill())
  gsap.set('.caption, #finale', { clearProps: 'all' })
})

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.autoClear = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.setScissorTest(true)

  const loader = new GLTFLoader()
  const load = (name) => loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`)
  const [small, film] = await Promise.all([load('loop-light'), load('finale')])
  let knot
  small.scene.traverse((o) => { if (o.isMesh) knot ??= o.geometry })

  const pmrem = new THREE.PMREMGenerator(renderer)
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()

  const studio = createStudio(renderer)
  const cluster = createCluster(knot, studio, calm)
  const ribbon = createRibbon()
  // The Blender file holds two scenes: the small knots gathering, and the film
  const [clip] = film.animations
  const part = (test) => new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter(test))
  const opening = createOpening(film, part((t) => t.name.startsWith('Knot')), knot, studio, calm)
  const finale = createFinale(film, part((t) => !t.name.startsWith('Knot')), environment)

  setUpScroll(ribbon, finale)
  setUpPointer(cluster, opening)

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
    opening.resize(el.hero.clientWidth, el.hero.clientHeight)
    cluster.resize(el.pile.clientWidth, el.pile.clientHeight)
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
      for (const view of [opening, cluster, finale]) view.setShadows(false)
    } else if (level < SHARPNESS.length - 1) {
      level++
      resize()
    } else if (cluster.count > 8) cluster.setCount(cluster.count - 4)
  }

  let last = performance.now()
  let lastScroll = -1
  let lastProgress = -1
  let lastFrame = -1
  const warmUp = last + 2500
  function frame(now) {
    requestAnimationFrame(frame)
    const ms = now - last
    last = now
    const dt = Math.min(ms / 1000, 0.05)

    const hero = el.hero.getBoundingClientRect()
    const rib = el.ribbon.getBoundingClientRect()
    const fin = el.finale.getBoundingClientRect()
    const pile = el.pile.getBoundingClientRect()
    const seeHero = visible(hero)
    const seeFinale = visible(fin)
    const seePile = visible(pile)
    const seeRibbon = visible(rib)
    const moved = scrollY !== lastScroll || ribbon.progress !== lastProgress || finale.pose.frame !== lastFrame
    // Nothing changed? Then draw nothing, which saves battery
    if (!dirty && !moved && !seeHero && !seePile) return
    dirty = false
    lastScroll = scrollY
    lastProgress = ribbon.progress
    lastFrame = finale.pose.frame
    if (now > warmUp && (seeHero || seeFinale || seePile)) watchSpeed(ms)

    renderer.setScissor(0, 0, W, H)
    renderer.clear()
    if (seeHero) {
      opening.update(dt)
      draw(opening, hero, hero)
    }
    if (seeRibbon) {
      ribbon.update(rib.top, W, H)
      draw(ribbon, { top: 0, height: H }, rib)
    }
    if (seeFinale) {
      finale.update()
      const pin = el.pin.getBoundingClientRect()
      draw(finale, calm ? { top: pin.top, height: H } : pin, fin)
    }
    if (seePile) {
      cluster.update(dt)
      draw(cluster, pile, pile)
    }
  }
  requestAnimationFrame(frame)
  if (import.meta.env.DEV) window.__site = { renderer, opening, cluster, ribbon, finale, get level() { return level } }
}

function setUpScroll(ribbon, finale) {
  const pose = finale.pose
  if (calm) {
    ribbon.progress = 1
    pose.frame = 165 // the finished knot
    return
  }

  gsap.to(ribbon, {
    progress: 1,
    ease: 'none',
    scrollTrigger: { trigger: el.ribbon, start: 'top 75%', end: 'bottom 75%', scrub: 0.5 },
  })

  // The finale is a film, and scrolling moves the playhead back and forth.
  // All numbers below are frame numbers, the same ones as in Blender's timeline.
  const [one, two] = document.querySelectorAll('.caption')
  const show = { opacity: 1, duration: 14, ease: 'power1.inOut' }
  const hide = { opacity: 0, duration: 14, ease: 'power1.inOut' }
  gsap
    .timeline({
      defaults: { ease: 'sine.inOut' },
      scrollTrigger: { trigger: el.finale, start: 'top 60%', end: 'bottom bottom', scrub: 0.5 },
    })
    .to(pose, { frame: FILM, duration: FILM, ease: 'none' }, 0)
    .fromTo(pose, { shift: 0.1 }, { shift: -0.14, duration: 36 }, 90)
    .to(pose, { shift: 0, duration: 22 }, 178)
    .to(one, show, 36)
    .to(one, hide, 88)
    .to(two, show, 124)
    .to(two, hide, 174)
    .fromTo(el.finale, { backgroundColor: '#0d5068' }, { backgroundColor: '#10191c', duration: 14, ease: 'none' }, 200)
}

function setUpPointer(cluster, opening) {
  const p = cluster.pointer
  const move = (x, y) => {
    opening.look.x = (x / innerWidth) * 2 - 1
    opening.look.y = 1 - (y / innerHeight) * 2
    const r = el.pile.getBoundingClientRect()
    if (!p.active) p.fresh = true
    p.x = ((x - r.left) / r.width) * 2 - 1
    p.y = 1 - ((y - r.top) / r.height) * 2
    p.active = y > r.top && y < r.bottom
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
