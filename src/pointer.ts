import { Vector3 } from 'three'
import type { viewer } from './view.ts'
import type { Rope } from './physics/model.ts'
import { at, type Manipulation, type XYZ } from './physics/manipulation.ts'

type State = { r: Rope; c: Manipulation }
const el = (id: string) => document.getElementById(id)!
export function pointer(view: ReturnType<typeof viewer>, current: () => State | null) {
  const { camera, canvas, point, controls } = view
  const vec = new Vector3()
  let active = -1,
    start = new Vector3(),
    x = 0,
    y = 0,
    depth = 0,
    hover = -1
  const info = el('gripState')
  const size = () => (camera.top - camera.bottom) / camera.zoom / canvas.clientHeight
  const screen = (r: Rope, u: number) => point(vec.fromArray(at(r, u)))
  function pick(r: Rope, e: PointerEvent) {
    const rect = canvas.getBoundingClientRect(),
      px = e.clientX - rect.left,
      py = e.clientY - rect.top
    let best = -1,
      score = Infinity
    for (const i of [0, r.n]) {
      const [a, b] = screen(r, i),
        d = Math.hypot(a - px, b - py)
      if (d < 16 && d < score) {
        best = i
        score = d
      }
    }
    if (best >= 0) return r.w[best] ? best : -1
    const limit = Math.max(10, 0.006 / size() + 4)
    score = Infinity
    let [a, b] = screen(r, 0)
    for (let i = 0; i < r.n; i++) {
      const [u, v] = screen(r, i + 1),
        dx = u - a,
        dy = v - b
      const t = Math.max(0, Math.min(1, ((px - a) * dx + (py - b) * dy) / (dx * dx + dy * dy || 1)))
      const d = Math.hypot(px - a - t * dx, py - b - t * dy)
      if (d <= limit && r.w[i] + r.w[i + 1] > 0) {
        const z = vec.fromArray(at(r, i + t)).project(camera).z
        if (d + z < score && (!Number.isInteger(i + t) || r.w[i + t])) {
          best = i + t
          score = d + z
        }
      }
      a = u
      b = v
    }
    return best
  }
  function release() {
    const id = active
    active = hover = -1
    current()?.c.release()
    controls.enabled = true
    if (id >= 0 && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    canvas.style.cursor = ''
  }
  function update(s: State) {
    const scale = size(),
      v = start.clone()
    v.addScaledVector(vec.set(1, 0, 0).applyQuaternion(camera.quaternion), x * scale)
    v.addScaledVector(vec.set(0, 1, 0).applyQuaternion(camera.quaternion), -y * scale)
    v.addScaledVector(camera.getWorldDirection(vec), depth)
    if (s.c.mode !== 'table') v.y = Math.max(0.006, v.y)
    s.c.move(v.toArray() as XYZ)
  }
  let originX = 0,
    originY = 0
  const consume = (e: Event) => {
    e.stopImmediatePropagation()
    e.preventDefault()
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      const s = current()
      if (!s || e.button !== 0 || active >= 0) return
      const u = pick(s.r, e)
      if (u < 0 || !s.c.grab(s.r, u)) return
      consume(e)
      controls.enabled = false
      active = e.pointerId
      start.fromArray(at(s.r, u))
      originX = e.clientX
      originY = e.clientY
      x = y = depth = 0
      canvas.setPointerCapture(active)
      canvas.style.cursor = 'grabbing'
    },
    true,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      const s = current()
      if (!s) return
      if (e.pointerId === active) {
        consume(e)
        x = e.clientX - originX
        y = e.clientY - originY
        update(s)
      } else if (active < 0 && !e.buttons) {
        hover = pick(s.r, e)
        canvas.style.cursor = hover < 0 ? 'grab' : 'pointer'
      }
    },
    true,
  )
  canvas.addEventListener(
    'wheel',
    (e) => {
      const s = current()
      if (!s || active < 0) return
      consume(e)
      depth = Math.max(
        -1.5,
        Math.min(1.5, depth + e.deltaY * (e.deltaMode === 1 ? 0.012 : e.deltaMode === 2 ? 0.15 : 0.0004)),
      )
      update(s)
    },
    { capture: true, passive: false },
  )
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(
      event,
      (e) => {
        if (e.pointerId === active) {
          consume(e)
          release()
        }
      },
      true,
    )
  canvas.addEventListener('pointerleave', () => {
    hover = -1
  })
  window.addEventListener('blur', release)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') release()
    if (
      !e.repeat &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      current() &&
      (e.code === 'KeyA' || e.code === 'KeyB')
    ) {
      e.preventDefault()
      el('pin' + e.code.slice(-1)).click()
    }
  })
  for (const key of ['A', 'B']) {
    el('pin' + key).onclick = () => {
      const s = current()
      if (!s) return
      const i = key === 'A' ? 0 : s.r.n
      release()
      s.c.anchor(s.r, i, !!s.r.w[i])
      draw()
    }
  }
  function place(id: string, p: XYZ) {
    const node = el(id),
      [a, b] = point(vec.fromArray(p))
    node.style.transform = 'translate(' + a + 'px,' + b + 'px) translate(-50%,-50%)'
  }
  function draw() {
    const s = current()
    if (!s) return
    const { r, c } = s
    for (const key of ['A', 'B']) {
      const i = key === 'A' ? 0 : r.n,
        fixed = !r.w[i],
        btn = el('pin' + key)
      place('end' + key, at(r, i))
      el('end' + key).classList.toggle('fixed', fixed)
      if (btn.getAttribute('aria-pressed') !== String(fixed)) {
        btn.setAttribute('aria-pressed', String(fixed))
        btn.textContent = key + (fixed ? ' · закреплён' : ' · свободен')
      }
    }
    const u = c.grip?.u ?? hover
    el('selected').hidden = u < 0
    if (u >= 0) place('selected', at(r, u))
    el('aim').hidden = !c.grip || vec.fromArray(at(r, u)).distanceTo(new Vector3(...c.grip.goal)) < 0.012
    if (c.grip) place('aim', c.grip.goal)
    info.textContent = c.grip ? 'Захват · ' + Math.round(depth * 1000) + ' мм' : 'Свободно'
    info.dataset.u = String(c.grip?.u ?? -1)
    info.dataset.position = JSON.stringify(at(r, c.grip?.u ?? r.n))
    info.dataset.depth = String(depth)
  }
  return { draw, release }
}
