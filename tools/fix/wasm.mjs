export function install(Contact, bytes) {
  const { memory, ptr, project } = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const original = Contact.prototype.plane
  const cache = new Map()
  function layout(n) {
    const all = new Float64Array(memory.buffer, ptr(), 14 * n + 6)
    return {
      x: all.subarray(0, 3 * n),
      old: all.subarray(3 * n, 6 * n),
      w: all.subarray(6 * n, 7 * n),
      b: all.subarray(7 * n, 10 * n),
      t: all.subarray(10 * n, 13 * n),
      d: all.subarray(13 * n, 14 * n),
      s: all.subarray(14 * n),
    }
  }
  Contact.prototype.plane = function (r, rad, final) {
    const n = r.n + 1
    if (n > 385) return original.call(this, r, rad, final)
    if (!cache.has(n)) cache.set(n, layout(n))
    const { x, old, w, b, t, d, s } = cache.get(n)
    x.set(r.x)
    old.set(r.old)
    w.set(r.w)
    b.set(this.budgets)
    t.set(this.tangents)
    s[0] = this.load
    s[1] = this.positive
    s[2] = this.D
    s[3] = this.traction
    s[4] = this.stuck
    s[5] = this.sliding
    if (project(n, rad, r.h * r.h, this.staticMu, this.kineticMu, +final))
      throw Error('Fixed support penetrates obstacle')
    r.x.set(x)
    this.budgets.set(b)
    this.tangents.set(t)
    for (const f of this.active) f.lambda = 0
    this.active.length = 0
    for (let i = 0; i < n; i++) {
      const l = b[3 * i + 1]
      if (!l) continue
      const row = this.rows[i]
      row.lambda = l
      row.first = i
      row.set(d[i], 0, 1, 0)
      this.active.push(row)
    }
    if (final) {
      this.count = this.active.length
      ;[this.load, this.positive, this.D, this.traction, this.stuck, this.sliding] = s
    }
  }
  return () => {
    Contact.prototype.plane = original
  }
}
