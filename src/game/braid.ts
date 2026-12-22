import * as T from 'three'
import type { Rope } from '../physics/model.ts'

const tau = 2 * Math.PI
const fract = (v: number) => v - Math.floor(v)
const wave = (v: number) => Math.cos(tau * v)

// A periodic height field in material space. Each turn has three lays,
// smaller spun yarns across each lay, and finer strands within those yarns.
export function hemp() {
  const n = 512,
    H = new Float32Array(n * n)
  const bytes = () => new Uint8Array(n * n * 4)
  const albedo = bytes(),
    normals = bytes(),
    rough = bytes()
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n,
        v = y / n,
        i = y * n + x
      const phase = 3 * (u - v) + 0.008 * wave(9 * u + 6 * v)
      const ridge = fract(phase) - 0.5
      const dome = Math.sqrt(1 - 3.91 * ridge * ridge)
      const strand = 12 * u + 19 * v + 0.44 * dome + 0.036 * wave(13 * u - 7 * v)
      const fibres =
        wave(strand * 4 + wave(11 * u + 9 * v) * 0.18) +
        0.55 * wave(strand * 7 + 5 * v) +
        0.4 * wave(strand * 9 - 8 * u)
      const grain = fract(Math.sin(i * 89.532) * 45656.356) - 0.5
      const bundle = Math.sqrt(0.51 - 0.49 * wave(strand))
      H[i] = dome + 0.096 * bundle + 0.012 * fibres + 0.008 * grain
      const c =
        (0.39 + 0.61 * dome) * (0.81 + 0.19 * bundle) +
        0.042 * fibres +
        0.085 * grain +
        0.027 * wave(23 * u + 28 * v)
      albedo.set([Math.min(255, 255 * c), Math.min(255, 220 * c), 170 * c, 255], 4 * i)
      const r = 215 + grain * 48 - 15 * bundle
      rough.set([r, r, r, 255], 4 * i)
    }
  const get = (x: number, y: number) => H[((y + n) % n) * n + ((x + n) % n)]
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = 8 * (get(x - 1, y) - get(x + 1, y)),
        b = 6 * (get(x, y - 1) - get(x, y + 1)),
        s = 127 / Math.hypot(a, b, 1)
      normals.set([128 + a * s, 128 + b * s, 128 + s, 255], 4 * (y * n + x))
    }
  function texture(a: Uint8Array, color = false) {
    const tex = new T.DataTexture(a, n, n)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.magFilter = T.LinearFilter
    tex.minFilter = T.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.anisotropy = 4
    if (color) tex.colorSpace = T.SRGBColorSpace
    tex.needsUpdate = true
    return tex
  }
  return new T.MeshStandardMaterial({
    map: texture(albedo, true),
    normalMap: texture(normals),
    roughnessMap: texture(rough),
    roughness: 1,
    metalness: 0,
    vertexColors: true,
  })
}

export function braid(n: number, steps: number, sides: number) {
  const rows = n * steps,
    width = sides + 1,
    total = (rows + 1) * width
  const geo = new T.BufferGeometry(),
    pos = new T.BufferAttribute(new Float32Array((total + 2) * 3), 3),
    norm = pos.clone()
  const uv = new T.BufferAttribute(new Float32Array((total + 2) * 2), 2),
    rgb = pos.clone()
  const ax = new Float32Array(total),
    ay = new Float32Array(total),
    indices: number[] = []
  for (let i = 0; i <= rows; i++) {
    const s = i / rows,
      edge = Math.min(s, 1 - s) * 1.44
    const color = new T.Color(edge > 0.003 && edge < 0.021 ? (s < 0.5 ? 0x67a5cd : 0xb86142) : 0xffffff)
    for (let j = 0; j <= sides; j++) {
      const k = i * width + j,
        u = j / sides,
        theta = j === sides ? 0 : u * tau
      const relief = 0.966 - 0.034 * wave((u - s * 30) * 3)
      ax[k] = relief * Math.cos(theta)
      ay[k] = relief * Math.sin(theta)
      uv.setXY(k, u, 30 * s)
      rgb.setXYZ(k, color.r, color.g, color.b)
      if (j < sides && i < rows) indices.push(k, k + 1, k + width, k + width, k + 1, k + width + 1)
      if (j < sides && !i) indices.push(total, k + 1, k)
      if (j < sides && i === rows) indices.push(total + 1, k, k + 1)
    }
  }
  for (let k = total; k < total + 2; k++) {
    rgb.setXYZ(k, 0.68, 0.6, 0.52)
    uv.setXY(k, 0.5, k === total ? 0 : 30)
  }
  geo.setIndex(indices)
  geo.setAttribute('position', pos.setUsage(T.DynamicDrawUsage))
  geo.setAttribute('normal', norm.setUsage(T.DynamicDrawUsage))
  geo.setAttribute('uv', uv)
  geo.setAttribute('color', rgb)
  const p = new T.Vector3(),
    t = new T.Vector3(),
    prev = new T.Vector3(1, 0, 0),
    root = new T.Vector3(0, 1, 0)
  const a = new T.Vector3(),
    b = new T.Vector3(),
    rot = new T.Quaternion(),
    last = new T.Vector3()
  const tangents = Array.from({ length: n + 1 }, () => new T.Vector3())
  function update(x: Float64Array, radius: number) {
    for (let i = 0; i <= n; i++) {
      const l = 3 * Math.max(0, i - 1),
        h = 3 * Math.min(i + 1, n)
      tangents[i].set(x[h] - x[l], x[h + 1] - x[l + 1], x[h + 2] - x[l + 2]).normalize()
    }
    // Transport the first frame in time and then along the curve. No
    // axis-dependent frame switch when the moving tip becomes vertical.
    root.applyQuaternion(rot.setFromUnitVectors(prev, tangents[0]))
    prev.copy(tangents[0])
    a.copy(root)
    last.copy(prev)
    for (let i = 0; i <= rows; i++) {
      const m = Math.min(n - 1, Math.floor(i / steps)),
        f = i / steps - m,
        j = m * 3
      p.set(
        x[j] + (x[j + 3] - x[j]) * f,
        x[j + 1] + (x[j + 4] - x[j + 1]) * f,
        x[j + 2] + (x[j + 5] - x[j + 2]) * f,
      )
      t.lerpVectors(tangents[m], tangents[m + 1], f).normalize()
      a.applyQuaternion(rot.setFromUnitVectors(last, t))
      b.crossVectors(t, a).normalize()
      a.crossVectors(b, t)
      last.copy(t)
      for (let k = i * width; k < (i + 1) * width; k++) {
        const X = ax[k] * a.x + ay[k] * b.x,
          Y = ax[k] * a.y + ay[k] * b.y,
          Z = ax[k] * a.z + ay[k] * b.z
        pos.setXYZ(k, p.x + radius * X, p.y + radius * Y, p.z + radius * Z)
        norm.setXYZ(k, X, Y, Z)
      }
      if (i === 0 || i === rows) {
        const k = i ? total + 1 : total,
          z = i ? 1 : -1
        pos.setXYZ(k, p.x, p.y, p.z)
        norm.setXYZ(k, t.x * z, t.y * z, t.z * z)
      }
    }
    norm.needsUpdate = pos.needsUpdate = true
  }
  return {
    geo,
    update,
    reset() {
      prev.set(1, 0, 0)
      root.set(0, 1, 0)
    },
  }
}

// Overlapping soft footprints follow the projected axis. A single ribbon
// folds into spikes at vertical tangents and tight reversals.
export function shadow(n: number) {
  const geo = new T.BufferGeometry(),
    samples = 3 * n
  const pos = new T.BufferAttribute(new Float32Array(samples * 12), 3)
  const attr = new T.BufferAttribute(new Float32Array(samples * 12), 3)
  const index: number[] = []
  for (let j = 0; j < samples * 4; j += 4) index.push(j, j + 2, j + 1, j + 1, j + 2, j + 3)
  geo.setIndex(index)
  geo.setAttribute('position', pos)
  geo.setAttribute('weight', attr)
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader:
      'attribute vec3 weight;varying vec3 v;void main(){v=weight;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:
      'varying vec3 v;void main(){float a=max(0.,exp(-5.*dot(v.xy,v.xy))-.00674);gl_FragColor=vec4(.045,.014,.004,v.z*a);}',
  })
  const mesh = new T.Mesh(geo, mat)
  mesh.frustumCulled = false
  function update(r: Rope, quality: number) {
    const x = r.x
    for (let i = 0; i < samples; i++) {
      const t = ((i % 3) + 0.5) / 3,
        j = i - (i % 3)
      const lift = Math.max(0, x[j + 1] + t * (x[j + 4] - x[j + 1]) - 0.006)
      const u = x[j] + t * (x[j + 3] - x[j]) - lift * 0.37 - 0.002
      const v = x[j + 2] + t * (x[j + 5] - x[j + 2]) + lift * 0.35 + 0.002
      const w = 0.02 + Math.min(lift, 0.16) * 0.15
      const alpha = (0.2 + 0.059 * quality) / (1 + lift * 26)
      for (let k = 0; k < 4; k++) {
        const a = k % 2 ? 1 : -1,
          b = k > 1 ? 1 : -1
        pos.setXYZ(i * 4 + k, u + w * a, 0.00033, v + w * b)
        attr.setXYZ(i * 4 + k, a, b, alpha)
      }
    }
    pos.needsUpdate = attr.needsUpdate = true
  }
  return { mesh, update }
}
