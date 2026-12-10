// The HUD: above every machine or icon its name, and an invisible button over it. Point at one and a
// box opens around the name, with the text below it. The name itself stays where it is and turns white.
// It only works while they stand still. "view" is the film or the icons, "items" their names and texts.

const GAP = 18 // between the box and what it belongs to

export function createHud(pin, view, items, kind) {
  const hud = document.createElement('div')
  hud.className = `hud ${kind}`
  hud.lang = 'nl'
  hud.hidden = true
  const tip = document.createElement('div')
  tip.className = 'tip'
  tip.id = `tip-${items[0].name}`
  tip.role = 'tooltip'
  const title = tip.appendChild(document.createElement('strong'))
  title.textContent = items[0].name
  // All texts lie on top of each other and one shows. So every box is as tall as the longest text,
  // and all names can stand on the spot where they will be in their box.
  const text = tip.appendChild(document.createElement('p'))
  const texts = items.map((item) => {
    const s = text.appendChild(document.createElement('span'))
    s.textContent = item.text
    return s
  })
  const line = document.createElement('i')
  line.className = 'leader'

  let over = -1 // the machine under the mouse
  let focus = -1 // the machine chosen by touch or keyboard
  let shown = -1

  const buttons = items.map(({ name }, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'hotspot'
    b.ariaLabel = name
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') over = i })
    b.addEventListener('pointerleave', () => { if (over === i) over = -1 })
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) focus = i })
    b.addEventListener('blur', () => { if (focus === i) focus = -1 })
    b.addEventListener('click', () => {
      // Not only for touch: Safari on iPhone doesn't say what kind of click this is
      view.press(i)
      focus = i
    })
    return b
  })
  // The names work like the buttons: point at them or tap them
  const labels = items.map(({ name }, i) => {
    const label = document.createElement('span')
    label.className = 'label'
    // Letter by letter, for the light that runs through it
    label.append(...[...name].map((letter, n) => {
      const span = document.createElement('span')
      span.textContent = letter
      span.style.setProperty('--i', n)
      return span
    }))
    label.ariaHidden = 'true'
    label.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') over = i })
    label.addEventListener('pointerleave', () => { if (over === i) over = -1 })
    label.addEventListener('click', () => {
      // Not only for touch: Safari on iPhone doesn't say what kind of click this is
      view.press(i)
      focus = i
    })
    return label
  })
  addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.hotspot, .label')) focus = -1 })
  addEventListener('keydown', (e) => { if (e.key === 'Escape') over = focus = -1 })
  hud.append(...buttons, ...labels, line, tip)
  pin.append(hud)

  function show(i) {
    if (shown === i) return
    buttons[shown]?.classList.remove('on')
    buttons[shown]?.removeAttribute('aria-describedby')
    shown = i
    hud.classList.toggle('open', i >= 0)
    if (i < 0) return
    buttons[i].classList.add('on')
    buttons[i].setAttribute('aria-describedby', tip.id)
    texts.forEach((s, k) => s.classList.toggle('now', k === i))
    title.textContent = items[i].name
    // Restart the opening animation
    for (const a of tip.getAnimations()) { a.cancel(); a.play() }
  }

  return {
    update(w, h) {
      if (!view.ready) {
        over = focus = -1
        show(-1)
        view.hover = -1
        hud.hidden = true
        return
      }
      hud.hidden = false
      const i = over >= 0 ? over : focus
      show(i)
      view.hover = i
      const tw = tip.offsetWidth
      const th = tip.offsetHeight
      const top = title.offsetTop // from the top of the box to the name
      buttons.forEach((b, k) => {
        const r = view.rect(k, w, h)
        b.style.transform = `translate(${r.x}px, ${r.y}px)`
        b.style.width = `${r.w}px`
        b.style.height = `${r.h}px`
        const middle = r.x + r.w / 2
        const label = labels[k]
        const lw = label.offsetWidth
        const left = Math.max(4, Math.min(w - lw - 4, middle - lw / 2))
        // An upright name (phone) can't take the place of the one in the box, so it steps aside
        const upright = label.offsetHeight > lw
        // Icons below each other leave no room above for a box. There the name stays close to its
        // icon and the box opens downward from it, over the icon.
        const stacked = kind === 'symbols' && w / h < 0.8
        // Otherwise the box sits above its machine, always inside the window
        const y = stacked ? r.y - label.offsetHeight - 4 - top : Math.max(16, r.y - GAP - th)
        label.style.translate = `${left}px ${upright ? r.y - GAP - label.offsetHeight : y + top}px`
        label.style.visibility = upright && k === i ? 'hidden' : ''
        if (k !== i) return
        const x = Math.max(16, Math.min(w - tw - 16, middle - tw / 2))
        tip.style.translate = `${x}px ${y}px`
        title.style.translate = upright ? '' : `${left + lw / 2 - x - tw / 2}px 0`
        line.style.translate = `${middle}px ${y + th}px`
        line.style.height = `${Math.max(0, r.y - y - th)}px`
        line.hidden = stacked
      })
    },
  }
}
