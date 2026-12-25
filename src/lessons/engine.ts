import { knots, type Mode, type Knot, type Step } from './catalog.ts'
import { Stability, crossings } from './validator.ts'
import type { Progress } from './progress.ts'
import type { Rope } from '../physics/model.ts'
import type { Controls, Recording } from '../physics/session.ts'
import { at, dist } from '../physics/manipulation.ts'

export class Mission {
  knot: Knot
  mode: Mode
  progress: Progress
  index = 0
  level = 0
  assisted = false
  complete = false
  synthetic = false
  offerUntil = -1
  last = -1
  lastTouch = -1
  lastStep = 0
  moves = 0
  observeMs = 0
  checks = 0
  cost = 0
  worst = 0
  stability = new Stability()
  message = ''
  history: string[] = []
  rim = [0, 0]
  inside = false
  height = 0
  touched = false
  get steps() {
    return knots[this.knot].steps
  }
  get step(): Step {
    return this.steps[this.index]
  }
  get verdict() {
    return this.stability.result
  }
  constructor(knot: Knot, mode: Mode, progress: Progress) {
    this.knot = knot
    this.mode = mode
    this.progress = progress
    this.help(mode === 'learn' ? 2 : 0)
    progress.save(knot)
  }
  help(level: number) {
    this.level = level
    this.assisted ||= level > 0
  }
  note(tick: number, line: string) {
    this.history.push(tick + ' · ' + line)
    if (this.history.length > 8) this.history.shift()
  }
  rewind(i: number, level: number, tick: number) {
    this.index = i
    this.last = -1
    this.lastStep = tick
    this.help(level)
    this.assisted = true
    this.complete = false
    this.stability = new Stability()
    this.offerUntil = -1
    this.message = ''
    this.rim = [0, 0]
    this.note(tick, 'Восстановлен шаг ' + (i + 1))
  }
  observe(r: Rope, input: Controls, log: Recording) {
    if (this.complete || (r.ticks - this.last < 75 && this.last !== -1)) return false
    const t = performance.now(),
      tick = (this.last = r.ticks)
    const left = input.grip,
      right = input.dual?.right
    const held = !!(left || right)
    if (held) {
      this.lastTouch = tick
      this.touched = true
    }
    if (
      this.touched &&
      (held || tick - this.lastTouch < 4608) &&
      this.stability.update(r.x, tick, held, this.knot)
    ) {
      const q = this.verdict
      this.checks++
      this.cost += q.ms
      this.worst = Math.max(this.worst, q.ms)
      if (q.status === 'CORRECT') {
        this.complete = true
        this.note(tick, 'Узел подтверждён')
        if (!this.synthetic) this.progress.save(this.knot, log, this.assisted)
      }
    }
    const changed = log.events.length !== this.moves
    this.moves = log.events.length
    let advanced = false
    if (!this.complete) {
      this.message = ''
      if (this.satisfied(r, input) && this.index < this.steps.length - 1) {
        this.note(tick, '✓ ' + this.step.title)
        this.index++
        this.lastStep = tick
        this.offerUntil = -1
        this.message = ''
        advanced = true
      } else if (!this.message && changed && tick - this.lastStep > 1920 * 16) this.offerUntil = tick + 6500
      if (!this.message && tick < this.offerUntil) this.message = 'Нужен пример? Выбери «Показать шаг»'
    }
    if (!held && this.touched && this.verdict.status !== 'IN_PROGRESS' && !this.complete) {
      this.message =
        this.verdict.kind === 'K01'
          ? 'Получился простой узел. Добавь обход ветви.'
          : this.verdict.kind === 'K02'
            ? 'Получилась восьмёрка. Попробуй без обхода.'
            : this.verdict.reason
    }
    this.observeMs += performance.now() - t
    return advanced
  }
  private satisfied(r: Rope, input: Controls) {
    const s = this.step,
      l = input.grip,
      g = s.hand === 'L' ? l : input.dual?.right
    const end = at(r, 96)
    if (s.action === 'drop') return !g
    if (s.action === 'release') return false
    if (s.action === 'take' && !g && s.frame === 0 && input.dual?.right)
      this.message = 'Выбери левую руку клавишей Q'
    if (!g) {
      if (s.action !== 'take') this.message = 'Захват потерян · повтори шаг'
      return false
    }
    if (Math.abs(g.u - s.u) > (s.u === 96 || s.u === 0 ? 1.6 : 4.2)) {
      this.message = 'Другая точка захвата · R и щёлкни по кольцу'
      return false
    }
    if (s.action === 'take') return true
    const [x, y, z] = at(r, g.u).map((v) => v * 1000),
      [tx, ty, tz] = s.target!
    const planar = Math.hypot(x - tx, z - tz)
    if (s.action === 'pull') {
      if (s.hand === 'R') return dist(at(r, 0), end) > 1.12
      return Math.sign(tx) * x > 445
    }
    if (s.action === 'move') return planar < 54 && y < 30
    const hits = crossings(r.x) ?? []
    const loop = hits.find((q) => q.a < 49 && q.b > 50 && q.b - q.a > 22 && q.top < 0)
    this.rim = loop ? [Math.ceil(loop.a), Math.floor(loop.b)] : [0, 0]
    if (s.action === 'over') {
      if (x < -140 && !loop) this.message = 'Конец нужен сверху · подними его колесом и повтори'
      return !!loop && x < -205 && planar < 92
    }
    this.inside = false
    this.height = 0
    if (loop) {
      let count = 0
      const [a, b] = this.rim
      for (let i = a, j = b; i <= b; j = i++) {
        const u = i * 3,
          v = j * 3,
          p = r.x
        this.height = Math.max(this.height, p[u + 1])
        if (
          p[u + 2] > end[2] !== p[v + 2] > end[2] &&
          end[0] < ((p[v] - p[u]) * (end[2] - p[u + 2])) / (p[v + 2] - p[u + 2]) + p[u]
        )
          count++
      }
      this.inside = count % 2 === 1
    }
    const through = hits.some((q) => q.a < 50 && q.b > 62 && q.top > 0)
    if (s.action === 'lower') return y <= 24 && g.goal[1] < 0.023 && (s.frame !== 13 || this.inside)
    if (s.action === 'raise') {
      if (s.u === 32 && !loop) this.message = 'Петля исчезла · вернись к перекрёстку'
      if (s.frame === 10 && !this.inside) this.message = 'Конец вне петли · верни его под край'
      return y >= ty * 0.64 && (s.u !== 32 || (!!loop && planar < 56)) && (s.frame !== 10 || this.inside)
    }
    if (!loop) {
      this.message = 'Расширь петлю или вернись на шаг назад'
      return false
    }
    if (s.action === 'enter') return this.inside && y > 54 && through
    if (s.action === 'under') {
      if (planar < 95 && !through) this.message = 'Ветвь должна быть сверху · подними её левой рукой'
      else if (this.knot === 'K01' && planar < 95 && !this.inside)
        this.message = 'Сдвинь конец внутрь контура'
      return through && y < 30 && (this.knot === 'K01' ? this.inside && x > -78 : planar < 73 && x > 0)
    }
    if (s.action === 'exit') {
      const ok =
        through && !this.inside && hits.length >= (this.knot === 'K01' ? 3 : 4) && Math.sign(tx) * x > 190
      if (!ok && planar < 110) this.message = 'Проход не виден · вернись к краю петли'
      return ok
    }
    return false
  }
}
