import { grips, type GripHost } from './game/grips.ts'
import { MOUSE, Vector2, Vector3 } from 'three'
import { DragPlane, selectPoint } from './camera.ts'
import type { viewer } from './view.ts'
import type { Rope } from './physics/model.ts'
import { twoHands, sides, type Side, at, type Manipulation, type XYZ } from './physics/manipulation.ts'

type State = { r: Rope; c: Manipulation }
const el = (id: string) => document.getElementById(id)!
export function pointer(view: ReturnType<typeof viewer>, current: () => State | null, rope: () => Rope) {
  const { rig, canvas, point, controls } = view
  let desk: ReturnType<typeof grips> | undefined
  const vec = new Vector3()
  let active = -1,
    drag: DragPlane | null = null,
    hover = -1
  const workMin = new Vector3(-1.07, 0.006, -0.58),
    workMax = new Vector3(1.07, 0.94, 0.58)
  const info = el('gripState')
  const cursor = new Vector2()
  function locate(e: MouseEvent) {
    const rect = canvas.getBoundingClientRect()
    return cursor.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2,
    )
  }
  function pick(r: Rope, e: PointerEvent, ends = true) {
    return selectPoint(rig.camera, r, locate(e), canvas.clientHeight, rig.aspect, ends, view.obstacle)
  }
  let chosen: Side = 'Left',
    rebase = false
  const keys = new Set<string>()
  const isDual = () => twoHands(current()?.c.mode ?? '')
  function stop() {
    desk?.stop()
    const id = active
    active = hover = -1
    drag = null
    rebase = false
    delete canvas.dataset.action
    controls.enabled = true
    el('cameraPanel').removeAttribute('inert')
    if (id >= 0 && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    canvas.style.cursor = ''
  }
  function choose(h: Side) {
    if (chosen !== h) stop()
    chosen = h
  }
  function release() {
    desk?.reset()
    stop()
    keys.clear()
    chosen = 'Left'
    const c = current()?.c
    c?.release()
    c?.release('Right')
  }
  function end() {
    if (isDual()) stop()
    else release()
  }
  let wheelTurns = 0,
    depthGain = 1,
    game = false,
    blocked = false
  function update(s: State, step = 0) {
    if (!drag) return
    const v = drag.goal(rig.camera, cursor, step * depthGain)
    if (s.c.mode !== 'table') v.y = Math.max(0.006, v.y)
    if (game) v.clamp(workMin, workMax)
    s.c.move(v.toArray() as XYZ, chosen)
  }
  const consume = (e: Event) => {
    e.stopImmediatePropagation()
    e.preventDefault()
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (blocked || desk?.enabled()) return
      const s = current()
      hover = -1
      if (e.button !== 0 || active >= 0 || e.shiftKey || e.metaKey || e.ctrlKey) return
      if (e.altKey) {
        const r = rope(),
          u = pick(r, e, false)
        if (u >= 0) {
          consume(e)
          delete canvas.dataset.action
          rig.local(new Vector3().fromArray(at(r, u)))
        }
        return
      }
      if (!s) return
      const u = pick(s.r, e)
      const existing = s.c.getGrip(chosen)
      if (!existing && (u < 0 || !s.c.grab(s.r, u, chosen))) {
        if (isDual() && u >= 0) {
          consume(e)
          el('lift').textContent = 'Точка занята · выберите участок дальше'
        }
        return
      }
      consume(e)
      el('lift').textContent = ''
      controls.enabled = false
      canvas.dataset.action = 'hold'
      active = e.pointerId
      drag = new DragPlane(rig.camera, cursor, new Vector3().fromArray(s.c.getGrip(chosen)!.goal))
      el('cameraPanel').setAttribute('inert', '')
      canvas.setPointerCapture(active)
      canvas.style.cursor = 'grabbing'
    },
    true,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (blocked || desk?.enabled()) return
      const s = current()
      if (!s) return
      if (e.pointerId === active) {
        consume(e)
        locate(e)
        if (isDual() && (rig.flight || keys.has('Space'))) {
          rebase = true
          return
        }
        if (rebase) {
          syncPlane()
          return
        }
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
      if (blocked || desk?.enabled()) return
      const s = current()
      if (active < 0) {
        consume(e)
        const r = rope()
        const u = selectPoint(
          rig.camera,
          r,
          locate(e),
          canvas.clientHeight,
          rig.aspect,
          false,
          view.obstacle,
        )
        rig.zoom(
          cursor,
          e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 180 : 1),
          u < 0 ? undefined : new Vector3().fromArray(at(r, u)),
        )
        return
      }
      if (!s) return
      consume(e)
      locate(e)
      if (isDual() && (rig.flight || keys.has('Space'))) return
      if (rebase) syncPlane()
      if (chosen === 'Right' && e.deltaY) wheelTurns++
      update(
        s,
        (isDual() && e.shiftKey ? 0.2 : 1) *
          e.deltaY *
          (e.deltaMode === 1 ? 0.012 : e.deltaMode === 2 ? 0.15 : 0.0004),
      )
    },
    { capture: true, passive: false },
  )
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(
      event,
      (e) => {
        if (e.pointerId === active) {
          consume(e)
          end()
        }
      },
      true,
    )
  canvas.addEventListener('pointerleave', () => {
    hover = -1
  })
  function syncPlane() {
    const g = current()?.c.getGrip(chosen)
    if (active >= 0 && g) drag = new DragPlane(rig.camera, cursor, new Vector3(...g.goal))
    rebase = false
  }
  function camera(id: string) {
    if (!isDual()) {
      view.preset(rope(), id)
      return
    }
    controls.enabled = true
    view.preset(rope(), id)
    controls.enabled = active < 0
    if (active >= 0) rebase = true
  }
  const presets: Record<string, string> = {
    Digit1: 'three',
    Digit2: 'top',
    Digit3: 'front',
    Digit4: 'side',
    KeyF: 'focus',
    KeyO: 'projection',
    Home: 'home',
  }
  window.addEventListener('blur', () => {
    keys.clear()
    if (!desk?.enabled()) end()
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  for (const side of sides) el('choose' + side).onclick = () => choose(side)
  let last = performance.now()
  function navigate() {
    const now = performance.now(),
      dt = Math.min(0.05, (now - last) * 0.001)
    last = now
    if (!keys.has('Space') || !isDual()) return
    const x = +keys.has('KeyD') - +keys.has('KeyA'),
      y = +keys.has('KeyW') - +keys.has('KeyS')
    if (!x && !y) return
    const p = rig.pose
    p.center.add(
      new Vector3(x, y, 0)
        .normalize()
        .applyQuaternion(rig.camera.quaternion)
        .multiplyScalar(dt * 0.6 * rig.span),
    )
    rig.cancel()
    rig.apply(p)
    if (active >= 0) rebase = true
  }
  const layer = el('markersLR')
  for (const side of sides) {
    const group = document.createElement('div')
    group.className = 'marker ' + side
    group.id = 'mark' + side
    group.innerHTML = '<i></i><b data-letter="' + side[0] + '"></b><em></em><u></u>'
    layer.append(group)
  }
  function dualDraw(r: Rope, c: Manipulation) {
    const project = (p: XYZ) => point(vec.fromArray(p))
    const place = (node: HTMLElement, x: number, y: number) =>
      (node.style.transform = 'translate(' + x + 'px,' + y + 'px)')
    if (rig.flight) hover = -1
    if (rebase && !rig.flight && !keys.has('Space')) syncPlane()
    for (const side of sides) {
      const g = c.getGrip(side),
        selected = chosen === side
      if (!game) {
        const btn = el('choose' + side)
        btn.setAttribute('aria-pressed', String(selected))
        btn.querySelector('small')!.textContent = g
          ? g.state === 'Holding'
            ? 'Удерживает'
            : 'Захват'
          : selected && hover >= 0
            ? 'Наведение'
            : 'Свободна'
      }
      const group = el('mark' + side)
      group.hidden = !g && (!selected || hover < 0)
      group.classList.toggle('active', selected)
      if (group.hidden) continue
      const [x, y] = project(at(r, g?.u ?? hover))
      const [a, b] = g ? project(g.goal) : [x, y]
      const [tx, ty] = g ? project(g.target) : [x, y]
      const [link, label, goal, target] = Array.from(group.children) as HTMLElement[]
      place(label, x, y)
      place(goal, a, b)
      place(target, tx, ty)
      const length = Math.hypot(a - x, b - y)
      goal.hidden = link.hidden = length < 10
      target.hidden = Math.hypot(tx - x, ty - y) < 10
      link.style.width = length + 'px'
      link.style.transform =
        'translate(' + x + 'px,' + y + 'px) rotate(' + Math.atan2(b - y, a - x) + 'rad)'
    }
    if (drag)
      el('lift').textContent =
        chosen[0] +
        ' · Глубина ' +
        Math.round(drag.depth * 1000) +
        ' мм   ·   Высота ' +
        Math.round((c.getGrip(chosen)?.goal[1] ?? 0) * 1000) +
        ' мм'
    else if (!game && !el('lift').textContent?.startsWith('Точка'))
      el('lift').textContent = 'Кольцо — захват · крест — цель'
  }
  window.addEventListener('keydown', (e) => {
    if (blocked || desk?.enabled() || e.defaultPrevented) return
    if (isDual()) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return
      const k = e.code
      if (k === 'Space' || (keys.has('Space') && ['KeyA', 'KeyD', 'KeyS', 'KeyW'].includes(k))) {
        keys.add(k)
        e.preventDefault()
        return
      }
      if (!['KeyQ', 'KeyE', 'KeyR', 'Tab', 'Escape'].includes(k) && !presets[k]) return
      e.preventDefault()
      if (e.repeat) return
      if (presets[k]) camera(presets[k])
      else if (k === 'KeyR' || k === 'Escape') {
        stop()
        current()?.c.release(chosen)
        if (k === 'Escape') current()?.c.release(chosen === 'Left' ? 'Right' : 'Left')
      } else choose(k === 'KeyQ' ? 'Left' : k === 'KeyE' ? 'Right' : chosen === 'Left' ? 'Right' : 'Left')
      return
    }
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
    node.style.visibility = Math.abs(vec.project(rig.camera).z) > 1 ? 'hidden' : ''
    node.style.transform = 'translate(' + a + 'px,' + b + 'px) translate(-50%,-50%)'
  }
  function draw() {
    const s = current()
    if (!s) return
    const { r, c } = s
    if (game && isDual()) {
      if (desk?.enabled()) desk.draw(s)
      else dualDraw(r, c)
      return
    }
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
    if (isDual()) {
      el('selected').hidden = el('aim').hidden = true
      dualDraw(r, c)
      return
    }
    const depth = drag?.depth ?? 0
    if (rig.flight) hover = -1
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
  function mode(dual: boolean) {
    layer.hidden = !dual
    desk?.configure()
    controls.mouseButtons.RIGHT = dual ? MOUSE.ROTATE : MOUSE.PAN
    el('lift').textContent = ''
  }
  return {
    draw,
    release,
    stop,
    choose,
    install(host: GripHost) {
      desk = grips(view, {
        ...host, current, select: choose, chosen: () => chosen,
        gain: () => depthGain, active: () => game && isDual(), locked: () => blocked,
      })
    },
    get spatial() { return !!desk?.enabled() },
    clearHistory() { desk?.reset() },
    configure(inGame: boolean, lock: boolean, depth: number) {
      game = inGame
      blocked = lock
      desk?.configure()
      depthGain = inGame ? depth : 1
      if (lock) {
        stop()
        keys.clear()
      }
    },
    get wheelTurns() {
      return wheelTurns
    },
    get depth() {
      return drag?.depth ?? 0
    },
    get hover() {
      return desk?.enabled() ? desk.hover : hover
    },
    mode,
    navigate,
    camera,
    get chosen() {
      return chosen
    },
    get moving() {
      return desk?.enabled() ? desk.moving : active >= 0
    },
  }
}
