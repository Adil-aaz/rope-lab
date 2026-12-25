import type { Knot } from './catalog.ts'
export type Axis = ArrayLike<number>
export type Verdict = 'CORRECT' | 'INCORRECT' | 'UNKNOWN' | 'IN_PROGRESS'
export type Result = {
  status: Verdict
  kind: Knot | 'none' | '?'
  reason: string
  views: number
  witnesses: number
  compact: boolean
  ms: number
}
type Crossing = { a: number; b: number; top: number; sign: number }
export function crossings(x: Axis, k = 0, h = 0, strict = false) {
  const p = new Float64Array(x.length),
    hits: Crossing[] = []
  for (let i = 0; i < x.length; i += 3) {
    p[i] = x[i] - k * x[i + 1]
    p[i + 1] = x[i + 1]
    p[i + 2] = x[i + 2] - h * x[i + 1]
  }
  // If the endpoints are exposed on opposite supporting lines, either
  // exterior half of a bounding rectangle closes this diagram without
  // adding a crossing. Require the condition in different projections.
  if (strict) {
    const last = x.length - 3,
      dx = p[last] - p[0],
      dz = p[last + 2] - p[2],
      span = dx * dx + dz * dz
    if (span < 0.12) return null
    for (let i = 3; i < last; i += 3) {
      const u = (p[i] - p[0]) * dx + (p[i + 2] - p[2]) * dz
      if (u <= 0.00015 || u >= span - 0.00015) return null
    }
  }
  for (let i = 0; i < p.length - 3; i += 3) {
    const ax = p[i],
      az = p[i + 2],
      dx = p[i + 3] - ax,
      dz = p[i + 5] - az
    for (let j = i + 6; j < p.length - 3; j += 3) {
      const u = p[j] - ax,
        v = p[j + 2] - az,
        ex = p[j + 3] - p[j],
        ez = p[j + 5] - p[j + 2],
        det = dx * ez - dz * ex
      if (!det) continue
      const s = (u * ez - v * ex) / det,
        t = (u * dz - v * dx) / det
      if (s < 0 || s >= 1 || t < 0 || t >= 1) continue
      const d = p[i + 1] + s * (p[i + 4] - p[i + 1]) - p[j + 1] - t * (p[j + 4] - p[j + 1])
      if (
        strict &&
        (Math.abs(d) * Math.hypot(1, k, h) < 0.009 ||
          Math.min(t, s, 1 - t, 1 - s) < 0.0001 ||
          Math.abs(det) < 1e-8 ||
          hits.length > 22)
      )
        return null
      hits.push({ a: i / 3 + s, b: j / 3 + t, top: Math.sign(d), sign: Math.sign(d * det) })
    }
  }
  return hits
}
// Order along the oriented rope. Positive labels visit the overpass.
function word(hits: Crossing[]) {
  const events = hits
    .flatMap(({ a, b, top }, i) => [
      [a, top * (i + 1)],
      [b, -top * (i + 1)],
    ])
    .sort((u, v) => u[0] - v[0])
  if (events.some(([u], i) => i && u - events[i - 1][0] < 0.0001)) return []
  return events.map((e) => e[1])
}
// Fox colouring matrix, one row per crossing, arcs between underpasses.
// An absolute minor distinguishes the two catalogue candidates (3 / 5).
function determinant(w: number[]) {
  const n = w.length / 2
  if (n < 2) return 1
  const m = Array.from({ length: n }, () => new Float64Array(n))
  let arc = 0
  for (const e of w) {
    const row = m[Math.abs(e) - 1]
    if (e > 0) row[arc] += 2
    else {
      row[arc]--
      arc = (arc + 1) % n
      row[arc]--
    }
  }
  let d = 1
  for (let i = 0; i < n - 1; i++) {
    let p = i
    for (let j = i + 1; j < n - 1; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j
    if (p !== i) [m[i], m[p]] = [m[p], m[i]]
    const z = m[i][i]
    if (Math.abs(z) < 1e-9) return 0
    d *= z
    for (let j = i + 1; j < n - 1; j++) {
      const v = m[j][i] / z
      for (let k = i + 1; k < n - 1; k++) m[j][k] -= v * m[i][k]
    }
  }
  return Math.round(Math.abs(d))
}
function canonical(w: number[], hits: Crossing[], n: number) {
  const sign = (a: number) => hits[Math.abs(a) - 1].sign
  while (w.length > 2 * n) {
    let changed = false
    for (let j = 0; j < w.length; j++) {
      const a = w[j],
        b = w[(j + 1) % w.length],
        k = w.indexOf(-a)
      const pair =
        a * b > 0 &&
        sign(a) !== sign(b) &&
        (w[(k + 1) % w.length] === -b || w[(k + w.length - 1) % w.length] === -b)
      if (a === -b || pair) {
        w = w.filter((e) => Math.abs(e) !== Math.abs(a) && Math.abs(e) !== Math.abs(b))
        changed = true
        break
      }
    }
    if (!changed) return false
  }
  if (
    w.length !== n * 2 ||
    !w.every(
      (e, i) => e * w[(i + 1) % w.length] < 0 && [3, w.length - 3].includes(Math.abs(i - w.indexOf(-e))),
    )
  )
    return false
  const writhe = Math.abs(w.reduce((s, e) => s + sign(e), 0)) / 2
  return n === 3 ? writhe === 3 : writhe === 0
}
const views = Array.from({ length: 22 }, (_, i) => {
  const a = 2.39996 * i + 0.28,
    s = 0.055 + (1.76 * i) / 21
  return [Math.cos(a) * s, Math.sin(a) * s]
})
export function classify(x: Axis, target: Knot): Result {
  const start = performance.now()
  let valid = 0,
    witnesses = 0,
    compact = 0
  const out = (status: Verdict, reason: string, kind: Result['kind'] = '?'): Result => ({
    status,
    reason,
    kind,
    views: valid,
    witnesses,
    compact: compact >= 2,
    ms: performance.now() - start,
  })
  if (x.length < 30 || x.length % 3) return out('UNKNOWN', 'Недостаточно точек')
  for (let i = 0; i < x.length; i += 3) {
    if (!Number.isFinite(x[i] + x[i + 1] + x[i + 2])) return out('UNKNOWN', 'Повреждённая ось')
    if (
      i &&
      Math.abs(Math.hypot(x[i] - x[i - 3], x[i + 1] - x[i - 2], x[i + 2] - x[i - 1]) - 0.015) > 0.003
    )
      return out('UNKNOWN', 'Неверный масштаб сегментов')
  }
  let det = 0
  for (const [k, h] of views) {
    const hits = crossings(x, k, h, true)
    if (!hits) continue
    const w = word(hits)
    if (w.length !== hits.length * 2) continue
    const d = determinant(w)
    if (!d) continue
    valid++
    if (det && d !== det) return out('UNKNOWN', 'Замыкания расходятся')
    det = d
    if (d === 1) continue
    if ((d === 3 || d === 5) && canonical(w, hits, d === 3 ? 3 : 4)) {
      witnesses++
      const lo = Math.min(...hits.map((q) => q.a)),
        hi = Math.max(...hits.map((q) => q.b))
      if (lo > 2 && hi < x.length / 3 - 3 && (hi - lo) * 0.015 < 0.64) compact++
    }
  }
  if (valid < 6) return out('UNKNOWN', 'Разведи хвосты, чтобы было видно переплетение')
  if (det === 1) return out('INCORRECT', 'Петля распустилась', 'none')
  if (witnesses < 2) return out('UNKNOWN', 'Нет двух ясных видов узла')
  const kind = det === 3 ? 'K01' : 'K02'
  if (kind !== target) return out('INCORRECT', 'Получился другой узел', kind)
  if (compact < 2) return out('IN_PROGRESS', 'Плавно разведи концы', kind)
  return out('CORRECT', 'Структура подтверждена', kind)
}
// Final acceptance is temporal, shared by the browser and the validation harness.
export class Stability {
  since = -1
  last = -1
  result: Result = {
    kind: '?',
    reason: 'Возьми верёвку',
    status: 'IN_PROGRESS',
    views: 0,
    witnesses: 0,
    compact: false,
    ms: 0,
  }
  update(x: Axis, tick: number, held: boolean, knot: Knot) {
    if (held) {
      this.since = this.last = -1
      this.result.status = 'IN_PROGRESS'
      this.result.reason = 'В руках'
      return false
    }
    if (this.last >= 0 && tick - this.last < 186) return false
    this.last = tick
    const q = (this.result = classify(x, knot))
    if (q.status !== 'CORRECT') {
      this.since = -1
      return true
    }
    if (this.since < 0) this.since = tick
    if (tick - this.since < 672) {
      q.status = 'IN_PROGRESS'
      q.reason = 'Проверяем после отпускания'
    }
    return true
  }
}
