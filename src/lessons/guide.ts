import { Vector3 } from 'three'
import type { viewer } from '../view.ts'
import type { Rope } from '../physics/model.ts'
import type { Mission } from './engine.ts'
import type { Knot } from './catalog.ts'
import ghost from './ghost.json' with { type: 'json' }
export type Show = 'step' | 'all' | 'result'
export class Playback {
  time = 0
  low = 0
  high = 0
  playing = true
  rate = 1
  mode: Show
  last = performance.now()
  constructor(m: Mission, mode: Show) {
    this.mode = mode
    const t = ghost[m.knot].t
    this.low = mode === 'step' && m.index ? t[m.index - 1] : 0
    this.high = mode === 'step' ? t[m.index] : t.at(-1)!
    this.time = mode === 'result' ? this.high : this.low
    this.playing = mode !== 'result'
  }
  advance(now: number, k: Knot) {
    if (this.playing) this.time += Math.max(0, Math.min(80, now - this.last)) * this.rate * 0.59
    this.last = now
    if (this.time >= this.high) {
      this.time = this.high
      this.playing = false
    }
    return ghost[k].t.findIndex((t) => t >= this.time)
  }
}
export class Guide {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  point = new Vector3()
  path = new Float32Array(194)
  view: ReturnType<typeof viewer>
  dash = [6, 8]
  empty: number[] = []
  constructor(view: ReturnType<typeof viewer>, canvas: HTMLCanvasElement) {
    this.view = view
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
  }
  project(x: number, y: number, z: number, i = 0) {
    const p = this.point.set(x, y, z).project(this.view.rig.camera)
    this.path[2 * i] = ((p.x + 1) * this.canvas.width) / 2
    this.path[2 * i + 1] = ((1 - p.y) * this.canvas.height) / 2
  }
  line(a: number, b: number, color: string, width: number, fill = false) {
    const c = this.ctx,
      p = this.path
    c.beginPath()
    for (let i = a; i <= b; i++) c.lineTo(p[2 * i], p[2 * i + 1])
    if (fill) {
      c.closePath()
      c.fillStyle = '#6cebd724'
      c.fill()
    }
    c.lineWidth = width
    c.strokeStyle = color
    c.stroke()
  }
  circle(x: number, y: number, r: number, color: string, fill = false) {
    const c = this.ctx
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.lineWidth = 2
    c.strokeStyle = color
    c.stroke()
    if (fill) {
      c.fillStyle = color
      c.fill()
    }
  }
  label(x: number, y: number, text: string, color: string) {
    const c = this.ctx
    c.font = '600 13px Segoe UI'
    c.textAlign = 'center'
    const w = c.measureText(text).width + 20
    x = Math.max(w / 2, Math.min(this.canvas.width - w / 2, x))
    c.beginPath()
    c.roundRect(x - w / 2, y - 15, w, 24, 6)
    c.fillStyle = '#17120eea'
    c.fill()
    c.fillStyle = color
    c.fillText(text, x, y + 2)
  }
  draw(r: Rope, m: Mission, t: number, demo: Playback | null) {
    const c = this.ctx,
      p = this.path,
      canvas = this.canvas
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth
      canvas.height = innerHeight
    }
    c.clearRect(0, 0, canvas.width, canvas.height)
    if (!demo && (!m.level || m.complete)) return
    c.lineCap = 'round'
    c.lineJoin = 'round'
    const phase = (t % 1350) / 1350
    const idx = demo ? demo.advance(t, m.knot) : m.index,
      s = m.steps[idx]
    const frames = ghost[m.knot].frames
    const f = demo ? Math.max(0, Math.min(frames.length - 1, demo.time / 76 - 1)) : 0
    const a = frames[Math.floor(f)],
      b = frames[Math.ceil(f)],
      w = f % 1
    for (let i = 0; i <= r.n; i++) {
      const j = 3 * i
      if (demo)
        this.project(
          (a[j] * (1 - w) + w * b[j]) * 0.001,
          (a[j + 1] * (1 - w) + w * b[j + 1]) * 0.001,
          (a[j + 2] * (1 - w) + w * b[j + 2]) * 0.001,
          i,
        )
      else this.project(r.x[j], r.x[j + 1], r.x[j + 2], i)
    }
    if (demo) {
      c.fillStyle = '#0e090651'
      c.fillRect(0, 0, canvas.width, canvas.height)
      const thickness = Math.max(5, Math.min(36, (canvas.height * 0.012) / this.view.rig.span))
      this.line(0, 96, '#10231f99', thickness + 3)
      this.line(0, 96, '#8bffe1bd', thickness)
      this.line(0, 96, '#edfff998', 1.6)
      for (const u of [0, 96]) this.circle(p[u * 2], p[u * 2 + 1], 5, u ? '#ffb881' : '#acffce', true)
      if (demo.mode === 'result') return
      this.label(canvas.width / 2, 54, s.title, '#fceac7')
    }
    const u = s.u,
      x = p[2 * u],
      y = p[2 * u + 1],
      blue = '#8eddff',
      mint = '#87ffdd'
    if (
      !demo &&
      m.level >= 2 &&
      m.rim[1] &&
      ['under', 'enter', 'raise', 'exit', 'lower'].includes(s.action)
    ) {
      const [i, j] = m.rim
      this.line(i, j, '#caffee95', 2, true)
      this.line(i, Math.min(i + 7, j), mint, 4)
      if (s.u === 96 && s.frame > 6 && !document.body.classList.contains('newGrips'))
        this.label(
          x,
          y + 49,
          m.inside ? (r.x[289] > m.height ? '↑ Над петлёй' : '↓ Внутри петли') : 'Вне петли',
          mint,
        )
    }
    this.line(Math.max(0, u - 2), Math.min(96, u + 2), '#56d2ff99', 11)
    this.circle(x, y, 13 + 3 * Math.sin(phase * 6.28), blue)
    if (!document.body.classList.contains('newGrips') || s.action === 'take' || demo) this.label(
      x,
      y - 36,
      document.body.classList.contains('newGrips')
        ? (s.hand === 'L' ? 'Круг' : 'Ромб') + (s.action === 'drop' ? ' · ×' : '')
        : (s.hand === 'L' ? 'Q · Левая' : 'E · Правая') + (s.action === 'drop' ? ' · R' : ''),
      blue,
    )
    if (demo || m.level < 2 || !s.target) return
    const [tx, ty, tz] = s.target
    this.project(tx * 0.001, ty * 0.001, tz * 0.001)
    const ex = p[0],
      ey = p[1],
      dx = ex - x,
      dy = ey - y,
      len = Math.hypot(dx, dy)
    const depth = s.action === 'raise' || s.action === 'lower'
    if (len > 20) {
      c.fillStyle = '#70fad63b'
      c.beginPath()
      c.ellipse(ex, ey, 23, 18, 0, 0, Math.PI * 2)
      c.fill()
      this.circle(ex, ey, 18, mint)
      const arc = s.action === 'over' ? -0.19 : 0
      const cx = (x + ex) / 2 + dy * arc,
        cy = (y + ey) / 2 - dx * arc
      c.beginPath()
      c.moveTo(x, y)
      c.quadraticCurveTo(cx, cy, ex, ey)
      c.lineWidth = 2
      c.strokeStyle = mint
      c.setLineDash(this.dash)
      c.stroke()
      c.setLineDash(this.empty)
      const q = 1 - phase
      this.circle(
        x * q * q + 2 * q * phase * cx + ex * phase * phase,
        y * q * q + 2 * q * phase * cy + ey * phase * phase,
        3,
        mint,
        true,
      )
      c.save()
      c.translate(ex, ey)
      c.rotate(Math.atan2(ey - cy, ex - cx))
      c.beginPath()
      c.moveTo(-10, -6)
      c.lineTo(0, 0)
      c.lineTo(-10, 6)
      c.stroke()
      c.restore()
    }
    if (
      depth ||
      s.action === 'over' ||
      s.action === 'under' ||
      s.action === 'enter' ||
      s.action === 'exit'
    ) {
      if (document.body.classList.contains('newGrips')) return
      const up = ty > 40
      this.label(
        len > 100 ? ex : x + 99,
        (len > 100 ? ey : y) + (up ? -28 : 30),
        depth ? (up ? '↑ Колесо вверх' : '↓ Колесо вниз') : up ? '↗ Сверху' : '↘ Снизу',
        m.message ? '#ffc176' : mint,
      )
    }
  }
}
