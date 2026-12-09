// The HUD: an invisible button over every machine, and a tooltip for the one you point at.
// It only works while the machines stand still.
import { PRODUCTS } from './products.js'

const SIGNS = '/\\|<>+=#%01'

export function createHud(pin, film, calm) {
  const hud = document.createElement('div')
  hud.className = 'hud'
  hud.lang = 'nl'
  hud.hidden = true
  const tip = document.createElement('div')
  tip.className = 'tip'
  tip.id = 'tip'
  tip.role = 'tooltip'
  const title = tip.appendChild(document.createElement('strong'))
  const text = tip.appendChild(document.createElement('p'))
  const line = document.createElement('i')
  line.className = 'leader'

  let over = -1 // the machine under the mouse
  let focus = -1 // the machine chosen by touch or keyboard
  let shown = -1
  let timer

  const buttons = PRODUCTS.map(({ name }, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'hotspot'
    b.ariaLabel = name
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') over = i })
    b.addEventListener('pointerleave', () => { if (over === i) over = -1 })
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) focus = i })
    b.addEventListener('blur', () => { if (focus === i) focus = -1 })
    b.addEventListener('click', (e) => {
      film.press(i)
      if (e.pointerType === 'touch') focus = i
    })
    return b
  })
  addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.hotspot')) focus = -1 })
  addEventListener('keydown', (e) => { if (e.key === 'Escape') over = focus = -1 })
  hud.append(...buttons, line, tip)
  pin.append(hud)

  // The name appears as if it's being decoded
  function decode(name) {
    clearInterval(timer)
    if (calm) return void (title.textContent = name)
    let n = 0
    const tick = () => {
      n += 1
      let word = name.slice(0, n)
      for (let k = n; k < name.length; k++) word += SIGNS[(k * 7 + n * 5) % SIGNS.length]
      title.textContent = word
      if (n >= name.length) clearInterval(timer)
    }
    tick()
    timer = setInterval(tick, 26)
  }

  function show(i) {
    if (shown === i) return
    buttons[shown]?.classList.remove('on')
    buttons[shown]?.removeAttribute('aria-describedby')
    shown = i
    hud.classList.toggle('open', i >= 0)
    if (i < 0) return
    buttons[i].classList.add('on')
    buttons[i].setAttribute('aria-describedby', 'tip')
    text.textContent = PRODUCTS[i].text
    // Measure with the full name, so the box doesn't change size while it's being decoded
    tip.style.width = ''
    title.textContent = PRODUCTS[i].name
    tip.style.width = `${Math.ceil(tip.offsetWidth)}px`
    decode(PRODUCTS[i].name)
    // Restart the opening animation
    for (const a of tip.getAnimations()) { a.cancel(); a.play() }
  }

  return {
    update(w, h) {
      if (!film.ready) {
        over = focus = -1
        show(-1)
        film.hover = -1
        hud.hidden = true
        return
      }
      hud.hidden = false
      const i = over >= 0 ? over : focus
      show(i)
      film.hover = i
      buttons.forEach((b, k) => {
        const r = film.rect(k, w, h)
        b.style.transform = `translate(${r.x}px, ${r.y}px)`
        b.style.width = `${r.w}px`
        b.style.height = `${r.h}px`
        if (k !== i) return
        // The tooltip sits above its machine, but always inside the window
        const tw = tip.offsetWidth
        const th = tip.offsetHeight
        const middle = r.x + r.w / 2
        const x = Math.max(16, Math.min(w - tw - 16, middle - tw / 2))
        const y = Math.max(16, r.y - th - 36)
        tip.style.translate = `${x}px ${y}px`
        line.style.translate = `${middle}px ${y + th}px`
        line.style.height = `${Math.max(0, r.y - y - th)}px`
      })
    },
  }
}
