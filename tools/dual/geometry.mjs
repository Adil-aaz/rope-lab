import { Vector3 as V, Line3, Triangle } from 'three'
const point = (x, i) => new V().fromArray(x, 3 * i)
const d = 0.012
// A local spanning disk for THIS recorded free loop. The rim follows material
// indices, including a short virtual closing edge between crossing strands.
export function frame(r, first = 21, last = 62, height = 0.025) {
  const rim = Array.from({ length: last - first + 1 }, (_, i) => point(r.x, first + i))
  const center = rim.reduce((a, b) => a.add(b), new V()).divideScalar(rim.length)
  center.y += height
  const end = point(r.x, r.n),
    faces = []
  let clearance = Infinity
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i],
      b = rim[(i + 1) % rim.length]
    const foot = new Line3(a, b).closestPointToPoint(end, true, new V())
    clearance = Math.min(clearance, foot.distanceTo(end))
    faces.push(new Triangle(center, a, b))
  }
  const dist = faces.map((t) => t.closestPointToPoint(end, new V()).distanceTo(end))
  const nearest = dist.indexOf(Math.min(...dist))
  const normal = faces[nearest].getNormal(new V())
  const signed = Math.sign(normal.dot(end.clone().sub(center))) * dist[nearest]
  return {
    tick: r.ticks,
    end,
    center,
    rim,
    faces,
    clearance,
    signed,
    nearest,
    closure: rim[0].distanceTo(rim.at(-1)),
  }
}
// Signed volume of a point and a moving triangle is cubic for linearly
// interpolated endpoints. Split at derivative roots before isolating crossings.
export function intersections(f, g) {
  const hits = []
  for (let i = 0; i < f.faces.length; i++) {
    const a = f.faces[i],
      b = g.faces[i]
    const at = (t) => new Triangle(...['a', 'b', 'c'].map((k) => a[k].clone().lerp(b[k], t)))
    const p = (t) => f.end.clone().lerp(g.end, t)
    function volume(t) {
      const q = at(t)
      return q.b.sub(q.a).cross(q.c.sub(q.a)).dot(p(t).sub(q.a))
    }
    const z = volume(0),
      pos = volume(1),
      neg = volume(-1),
      two = volume(2)
    const B = (pos + neg) / 2 - z,
      A = (two - z - 4 * B - pos + neg) / 6,
      C = (pos - neg) / 2 - A
    const disc = B * B - 3 * A * C
    const cuts = [0, 1]
    if (disc > 0) {
      const roots = A
        ? [(-B + Math.sqrt(disc)) / (3 * A), (-B - Math.sqrt(disc)) / (3 * A)]
        : [-C / (2 * B)]
      cuts.push(...roots.filter((t) => t > 0 && t < 1))
    }
    cuts.sort((a, b) => a - b)
    for (let j = 1; j < cuts.length; j++) {
      let lo = cuts[j - 1],
        hi = cuts[j]
      if (volume(lo) * volume(hi) > 0) continue
      for (let k = 0; k < 45; k++) {
        const mid = (lo + hi) / 2
        if (volume(mid) * volume(lo) > 0) lo = mid
        else hi = mid
      }
      const t = (lo + hi) / 2
      const face = at(t),
        point = p(t),
        bc = face.getBarycoord(point, new V())
      if (!bc || Math.min(...bc) < -1e-8) continue
      const normal = face.getNormal(new V())
      const clearance = Math.min(
        ...f.rim.map((a, k) => {
          const j = (k + 1) % f.rim.length
          return new Line3(a.clone().lerp(g.rim[k], t), f.rim[j].clone().lerp(g.rim[j], t))
            .closestPointToPoint(point, true, new V())
            .distanceTo(point)
        }),
      )
      hits.push({
        tick: f.tick + t,
        face: i,
        barycentric: bc.toArray(),
        point: point.toArray(),
        normal: normal.toArray(),
        normalStep: g.end.clone().sub(f.end).dot(normal),
        clearance,
      })
    }
  }
  return hits
}
export function proof(frames) {
  const hits = frames.slice(1).flatMap((f, i) => intersections(frames[i], f))
  const a = frames[0],
    b = frames.at(-1)
  const folds = frames.reduce((n, f) => n + defects(f), 0)
  const opening = Math.min(...frames.map((q) => q.clearance))
  const gap = Math.max(...frames.map((q) => q.closure))
  const travel = a.end.distanceTo(b.end)
  const hit = hits[0]
  const normalTravel = hit
    ? b.end
        .clone()
        .sub(a.end)
        .dot(new V(...hit.normal))
    : 0
  const consecutive = frames.every((f, i) => f.tick === a.tick + i)
  const ok =
    hits.length === 1 &&
    consecutive &&
    !folds &&
    a.signed < -d &&
    b.signed > d &&
    opening > d &&
    gap <= 4 * d &&
    travel > 2 * d &&
    normalTravel > d &&
    hit.normalStep > 0 &&
    hit.clearance > d &&
    Math.min(...hit.barycentric) > 1e-5
  return {
    status: ok ? 'PASS' : 'UNKNOWN',
    hits,
    folds,
    opening,
    gap,
    travel,
    normalTravel,
    frames: frames.map(survey),
  }
}
export function survey(f) {
  const { tick, clearance, signed, nearest, closure } = f
  return { tick, clearance, signed, nearest, closure, end: f.end.toArray(), center: f.center.toArray() }
}
export function defects(f) {
  let n = 0
  for (let i = 0; i < f.faces.length; i++) {
    const t = f.faces[i],
      normal = t.getNormal(new V())
    if (t.getArea() < 1e-9) n++
    for (let j = 0; j < f.faces.length; j++) {
      if (j === i || Math.abs(i - j) === 1 || Math.abs(i - j) === f.faces.length - 1) continue
      const { b, c } = f.faces[j]
      const a = normal.dot(b.clone().sub(t.a)),
        d = normal.dot(c.clone().sub(t.a))
      if (a * d <= 0 && a !== d && t.containsPoint(b.clone().lerp(c, a / (a - d)))) n++
    }
  }
  return n
}
