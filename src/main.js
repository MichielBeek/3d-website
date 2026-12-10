import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { createFilm, SEAM, START } from './film.js'
import { createIcons } from './icons.js'
import { createHud } from './hud.js'
import { createRedLine } from './redline.js'
import { prepareMachines } from './machines.js'
import { createLogo } from './logo.js'
import { ICONS, PRODUCTS } from './products.js'
import { createPile } from './pile.js'
import { createStudio } from './studio.js'

gsap.registerPlugin(ScrollTrigger)

const root = document.documentElement
const canvas = document.querySelector('#stage')
const el = {
  hero: document.querySelector('#hero'),
  finale: document.querySelector('#finale'),
  pin: document.querySelector('#finale .pin'),
  icons: document.querySelector('#icons'),
  iconsPin: document.querySelector('#icons .pin'),
  names: document.querySelectorAll('#icons .name'),
  heading: document.querySelector('#icons .heading'),
  heroPin: document.querySelector('#hero .pin'),
  pile: document.querySelector('#pile'),
  stage: document.querySelector('#pile .stage'),
}
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
if (calm) root.classList.add('still')

setUpScrollCue()
start().catch((error) => {
  console.warn('Showing the page without 3D:', error)
  root.classList.add('still', 'no-webgl')
  ScrollTrigger.getAll().forEach((t) => t.kill())
  gsap.set('.caption, #finale, .blackout', { clearProps: 'all' })
})

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.toneMapping = THREE.LinearToneMapping // keeps red pure red
  renderer.autoClear = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.setScissorTest(true)

  const loader = new GLTFLoader()
  const load = (name) => loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`)
  const [models, movie, sign, symbols] = await Promise.all([load('machines'), load('film'), load('logo'), load('icons')])
  const kinds = prepareMachines(models)
  const studio = createStudio(renderer)
  const daylight = createStudio(renderer, 0.3)
  // The logo is on the page twice: at the top and at the end. Each needs its own copy of the model.
  const copy = { scene: sign.scene.clone(true) }
  const opening = createLogo(sign, studio, el.heroPin, calm)
  const closer = createLogo(copy, studio, el.stage, calm)
  const pile = createPile(kinds, daylight, closer, { calm, seed: 11 })
  const film = createFilm(movie, daylight, calm)
  const hud = createHud(el.pin, film, PRODUCTS, 'products')
  if (!calm) el.pin.append(el.iconsPin) // the icons follow the film without a break
  const icons = createIcons(symbols, daylight, calm)
  const iconsHud = createHud(el.iconsPin, icons, ICONS, 'symbols')

  const redLine = createRedLine(calm)
  const sentence = document.querySelector('#pile h2')
  const cue = document.querySelector('#scroll-cue')
  setUpScroll(opening, film, icons)
  setUpPointer(pile, opening, closer, film, icons)
  addEventListener('pointermove', (e) => { Object.assign(redLine.pointer, { x: e.clientX, y: e.clientY, active: e.pointerType === 'mouse' }) }, { passive: true })
  root.addEventListener('pointerleave', () => { redLine.pointer.active = false })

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
    opening.resize(el.heroPin.clientWidth, el.heroPin.clientHeight)
    pile.resize(el.stage.clientWidth, el.stage.clientHeight)
    film.resize(el.pin.clientWidth, calm ? H : el.pin.clientHeight)
    const headroom = (el.heading.getBoundingClientRect().bottom - el.iconsPin.getBoundingClientRect().top) / el.iconsPin.clientHeight
    icons.resize(el.iconsPin.clientWidth, el.iconsPin.clientHeight, headroom)
    // The red line is laid out around the two headlines
    const pin = el.iconsPin.getBoundingClientRect()
    const below = el.pile.getBoundingClientRect()
    const words = sentence.getBoundingClientRect()
    const stage = el.stage.getBoundingClientRect()
    const ring = closer.ring(stage.width, stage.height)
    redLine.resize({
      w: W,
      h: pin.height || H,
      start: el.heading.getBoundingClientRect().bottom - pin.top,
      top: words.top - below.top,
      bottom: words.bottom - below.top,
      logo: { x: ring.x, y: stage.top - below.top + ring.y, r: ring.r },
      release: below.top + scrollY - (pin.height || H),
      pixelRatio: renderer.getPixelRatio(),
    })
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

  // ---- Get everything ready while you look at the logo ----
  // The first time a scene is drawn, the graphics card needs a moment to prepare. Without this the page
  // would freeze when you get there.
  const ready = []
  async function prepare() {
    for (const view of [film, icons, pile, closer, redLine]) {
      await renderer.compileAsync(view.scene, view.camera)
      ready.push(view)
    }
  }
  // Draws a whole scene inside a single pixel
  function drawOnce({ scene, camera }) {
    const skipped = []
    scene.traverse((o) => { if (o.frustumCulled) skipped.push(o) })
    for (const o of skipped) o.frustumCulled = false
    renderer.setScissor(0, 0, 1, 1)
    renderer.render(scene, camera)
    for (const o of skipped) o.frustumCulled = true
    dirty = true
  }
  prepare().catch((error) => console.warn('Could not prepare the scenes:', error))

  // ---- Keep it smooth on slower computers ----
  let frames = 0
  let total = 0
  let slowest = 0 // how slow it was with everything on
  let settled = false
  const useShadows = (on) => {
    shadows = on
    for (const view of [opening, closer, pile, film, icons]) view.setShadows(on)
  }
  function watchSpeed(ms) {
    if (settled || ms > 100) return // over 100: tab was hidden or page was loading
    frames++
    total += ms
    if (frames < 60) return
    const average = total / frames
    frames = total = 0
    if (average < 22) return
    if (shadows) {
      slowest = average
      useShadows(false)
    } else if (level < SHARPNESS.length - 1) {
      level++
      resize()
    } else if (average > slowest * 0.85) {
      // It made no difference: the browser itself is holding back, to save battery for example.
      // Then it might as well look good.
      settled = true
      level = 0
      useShadows(true)
      resize()
    }
  }

  let last = performance.now()
  let lastScroll = -1
  const warmUp = last + 2500
  function frame(now) {
    requestAnimationFrame(frame)
    const ms = now - last
    last = now
    const dt = Math.min(ms / 1000, 0.05)

    const hero = el.hero.getBoundingClientRect()
    const fin = el.finale.getBoundingClientRect()
    const end = el.stage.getBoundingClientRect()
    const seeHero = visible(hero)
    const seeFinale = visible(fin)
    const ico = el.icons.getBoundingClientRect()
    const seePile = visible(end)
    // The film and the icons share one part of the page. Past the seam you see the icons.
    const second = !calm && film.pose.frame >= SEAM - 0.01
    const seeIcons = calm ? visible(ico) : seeFinale && second
    el.finale.classList.toggle('second', second)
    // Among the products the scroll sign steps aside, to not stand in front of a machine
    cue.classList.toggle('aside', seeFinale && film.ready)
    const moved = scrollY !== lastScroll
    if (ready.length) drawOnce(ready.shift())
    // Nothing changed? Then draw nothing, which saves battery
    if (!dirty && !moved && !seeHero && !seePile && ((!seeFinale && !seeIcons) || calm)) return
    dirty = false
    lastScroll = scrollY
    if (now > warmUp && (seeHero || seeFinale || seeIcons || seePile)) watchSpeed(ms)

    renderer.setScissor(0, 0, W, H)
    renderer.clear()
    // The red line first, so everything else stands in front of it
    const stage = el.stage.getBoundingClientRect()
    const ring = closer.ring(stage.width, stage.height)
    const withLine = redLine.update(dt, {
      logo: { x: ring.x, y: stage.top + ring.y, r: ring.r },
      scroll: scrollY,
      top: el.iconsPin.getBoundingClientRect().top,
      shown: calm || ((second || !seeFinale) && icons.built(0) > 0.8 && (seeFinale || seePile)),
    })
    if (withLine) {
      renderer.setViewport(0, 0, W, H)
      renderer.render(redLine.scene, redLine.camera)
    }
    if (seeHero) opening.update(dt)
    if (seeFinale) {
      hud.update(el.pin.clientWidth, el.pin.clientHeight)
      const pin = el.pin.getBoundingClientRect()
      // The film already starts while you fly through the logo. Until its part of the page has
      // arrived, it fills the whole window, behind the logo, and comes out of the dark.
      const early = !calm && pin.top > 0
      const light = early ? Math.min(1, (opening.dive - 0.5) / 0.35) : 1
      if (!second && light > 0) {
        film.update(dt)
        renderer.toneMappingExposure = light
        if (early) draw(film, { top: 0, height: H }, { top: 0, bottom: H })
        else draw(film, calm ? { top: pin.top, height: H } : pin, fin)
        renderer.toneMappingExposure = 1
        renderer.clearDepth()
      }
    }
    if (seeHero) draw(opening, el.heroPin.getBoundingClientRect(), hero)
    if (seeIcons) {
      icons.update(dt)
      const w = el.iconsPin.clientWidth
      const h = el.iconsPin.clientHeight
      iconsHud.update(w, h)
      el.heading.style.opacity = Math.max(0, icons.built(0) * 5 - 4)
      el.names.forEach((name, i) => {
        const p = icons.foot(i, w, h)
        name.style.translate = `calc(${p.x}px - 50%) ${p.y}px`
        name.style.opacity = Math.max(0, icons.built(i) * 5 - 4)
      })
      draw(icons, el.iconsPin.getBoundingClientRect(), calm ? ico : fin)
    }
    if (seePile) {
      pile.update(dt)
      closer.charge = redLine.charge
      closer.update(dt)
      draw(pile, end, end)
      renderer.clearDepth()
      draw(closer, end, end) // the logo, in the middle of the machines
    }
  }
  requestAnimationFrame(frame)
  if (import.meta.env.DEV) window.__site = { renderer, opening, closer, pile, film, icons, redLine, get level() { return level } }
}

// The arrows at the bottom: gone while you scroll, back when you stop, and gone for good at the end of the page
function setUpScrollCue() {
  const cue = document.querySelector('#scroll-cue')
  let timer
  const check = () => {
    const left = root.scrollHeight - innerHeight - scrollY
    cue.classList.toggle('away', left < innerHeight * 0.6)
  }
  addEventListener('scroll', () => {
    cue.classList.add('away')
    clearTimeout(timer)
    timer = setTimeout(check, 1200)
  }, { passive: true })
  addEventListener('resize', check)
  cue.addEventListener('click', () => scrollBy({ top: innerHeight, behavior: calm ? 'auto' : 'smooth' }))
}

function setUpScroll(opening, film, icons) {
  const { pose } = film
  if (calm) {
    pose.frame = 110 // some machines open, some closed
    return
  }

  // The opening: scrolling flies the camera through the logo
  gsap
    .timeline({
      defaults: { ease: 'none' },
      scrollTrigger: { trigger: el.hero, start: 'top top', end: 'bottom bottom', scrub: 0.6 },
    })
    .to(opening, { dive: 1, duration: 1 }, 0)
    .to('#hero', { '--glow': 0, duration: 0.3 }, 0.7)

  // The film: scrolling moves the playhead back and forth.
  // The numbers are frames, the same ones as in Blender's timeline. At the start the film pauses
  // for a while, so you can point at the machines. At the seam a panel fills the screen and the light
  // goes out for a moment. When it's back, you're looking at a part of the headset.
  const INTRO = 28 // steps in which the machines arrive
  const PAUSE = 15
  // After the pause the machines quickly come apart, and just before the seam the film slows down,
  // so the camera turns calmly from one scene into the other. Between those it plays one frame per step.
  const APART = 90 // frame
  const SLOW = 180 // frame
  const START_TIME = INTRO + PAUSE
  const APART_TIME = START_TIME + 24
  const SLOW_TIME = APART_TIME + SLOW - APART
  const slowing = (SEAM - SLOW) / 0.75
  const CUT = SLOW_TIME + slowing
  // Starts calmly and ends at the speed of the part after it
  const pull = 24 / (APART - START)
  const away = (t) => t * t * (3 - 2 * t) + pull * t * t * (t - 1)
  const brake = (t) => (t - t * t / 4) / 0.75 // ends at half the speed
  // From the pause until the icons are together, everything takes this much of the scrolling that the
  // numbers below say. Smaller is faster. #finale in style.css is as tall as all of it together.
  const PACE = 0.5
  const at = (step) => START_TIME + (step - START_TIME) * PACE
  const long = (steps) => steps * PACE
  const show = { opacity: 1, duration: 12, ease: 'power1.inOut' }
  const hide = { opacity: 0, duration: long(12), ease: 'power1.inOut' }
  gsap
    .timeline({ scrollTrigger: { trigger: el.finale, start: 'top 60%', end: 'bottom bottom', scrub: 0.5 } })
    .to(pose, { frame: START, duration: INTRO, ease: 'none' }, 0)
    // The red light only comes on once this part fills the window; before that you would see its edge
    .to('#finale', { '--glow': 0.3, duration: START_TIME - 26, ease: 'none' }, 26)
    .to(pose, { frame: APART, duration: long(24), ease: away }, START_TIME)
    .to(pose, { frame: SLOW, duration: long(SLOW - APART), ease: 'none' }, at(APART_TIME))
    .to(pose, { frame: SEAM, duration: long(slowing), ease: brake }, at(SLOW_TIME))
    .to('.caption', show, INTRO - 4)
    .to('.caption', hide, at(START_TIME + 3))
    .to('#finale', { '--glow': 1, duration: long(60), ease: 'sine.inOut' }, START_TIME)
    .to('#finale .blackout', { opacity: 1, duration: long(1), ease: 'power1.in' }, at(CUT - 1))
    .to('#finale .blackout', { opacity: 0, duration: long(2.5), ease: 'power1.out' }, at(CUT))
    // The camera flies on between the loose parts of the icons, glides out while everything comes
    // together, and then they wait for the mouse
    .to(icons, { progress: 1, duration: long(93), ease: 'none' }, at(CUT))
    // While they come together, the red light dims to what it was among the products
    .to('#finale', { '--glow': 0.3, duration: long(44), ease: 'sine.inOut' }, at(CUT + 47))
    .to({}, { duration: 36 })
}

function setUpPointer(pile, opening, closer, film, icons) {
  const p = pile.pointer
  // The same spot, measured inside a part of the page: -1 to 1
  const place = (pin, x, y) => {
    const r = pin.getBoundingClientRect()
    return { x: ((x - r.left) / r.width) * 2 - 1, y: 1 - ((y - r.top) / r.height) * 2, active: y > r.top && y < r.bottom }
  }
  el.heroPin.addEventListener('click', (e) => {
    const { x, y } = place(el.heroPin, e.clientX, e.clientY)
    opening.click(x, y)
  })
  el.stage.addEventListener('click', (e) => {
    const { x, y } = place(el.stage, e.clientX, e.clientY)
    if (closer.click(x, y)) pile.blast()
  })
  const move = (x, y) => {
    film.mouse = icons.mouse = (x / innerWidth) * 2 - 1
    Object.assign(opening.pointer, place(el.heroPin, x, y))
    Object.assign(closer.pointer, place(el.stage, x, y))
    const r = el.stage.getBoundingClientRect()
    if (!p.active) p.fresh = true
    p.x = ((x - r.left) / r.width) * 2 - 1
    p.y = 1 - ((y - r.top) / r.height) * 2
    p.active = y > r.top && y < r.bottom
  }
  const stop = () => { p.active = opening.pointer.active = closer.pointer.active = false }
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') move(e.clientX, e.clientY) }, { passive: true })
  root.addEventListener('pointerleave', stop)
  const touch = (e) => move(e.touches[0].clientX, e.touches[0].clientY)
  addEventListener('touchstart', touch, { passive: true })
  addEventListener('touchmove', touch, { passive: true })
  addEventListener('touchend', stop, { passive: true })
  addEventListener('touchcancel', stop, { passive: true })
}
