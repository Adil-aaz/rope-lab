/// <reference types="vite/client" />
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Rope } from '../physics/model.ts'
import { peg } from '../physics/manipulation.ts'
import { braid, hemp, shadow } from './braid.ts'
import boards from './walnut.png?inline'
import vista from './harbor.png?inline'

const pi = Math.PI
type Mat = T.Material
const loader = new T.TextureLoader()
function photo(url: string) {
  const map = loader.load(url)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  map.wrapS = map.wrapT = T.RepeatWrapping
  return map
}
// Static window illumination and occlusion, evaluated once in worktop UVs.
function sunlight() {
  const image = document.createElement('canvas')
  image.width = 1024
  image.height = 512
  const ctx = image.getContext('2d')!
  const pixels = ctx.createImageData(1024, 512)
  const sat = (v: number) => Math.min(1, Math.max(0, v))
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 1024; x++) {
      const u = x / 1024,
        v = y / 512
      const a = u + 0.36 * v - 0.18,
        b = v - 0.12 * u
      const inside = sat((a - 0.22) * 25) * sat((1.19 - a) * 25) * sat((0.81 - b) * 25)
      const frame =
        sat((Math.abs(Math.sin(a * 15)) - 0.04) * 4) * sat((Math.abs(Math.sin(b * 9 + 0.49)) - 0.08) * 4)
      const light = 0.15 + 0.6 * inside * (0.25 + 0.75 * frame) + 0.23 * Math.sin(pi * u)
      const edge = 0.45 + 0.55 * sat(10 * Math.min(u, 1 - u, v, 1 - v))
      const i = (x + y * 1024) * 4
      pixels.data.set([6, 3, 2, Math.round(168 * (1 - light * edge))], i)
    }
  ctx.putImageData(pixels, 0, 0)
  return new T.CanvasTexture(image)
}
export function workshop(renderer: T.WebGLRenderer) {
  const scene = new T.Scene(),
    wood = photo(boards),
    sea = photo(vista)
  scene.background = new T.Color(0x35241c)
  const sky = new T.HemisphereLight(0xfff1db, 0x907562, 1.47)
  const sun = new T.DirectionalLight(0xffe0ad, 3.05)
  sun.position.set(2.3, 3, -2.4)
  const fill = new T.DirectionalLight(0xb6c2cc, 0.69)
  fill.position.set(-2, 1, 2)
  scene.add(sky, sun, fill)
  const timber = (color: number) => new T.MeshLambertMaterial({ color, map: wood })
  const oak = timber(0xd7ab8f),
    dark = timber(0x875840),
    teak = timber(0xffe8c6)
  const paint = (color: number) => new T.MeshLambertMaterial({ color })
  const iron = paint(0x312f2c),
    black = paint(0x181515),
    hempBrown = paint(0x94704b),
    canvas = paint(0xceb287),
    green = paint(0x304846),
    russet = paint(0x81412b)
  const brass = new T.MeshStandardMaterial({ color: 0xc08b43, roughness: 0.35, metalness: 0.46 })
  // Consolidate fixed scenery by material. No per-frame traversal of the prop pieces.
  const groups = new Map<Mat, T.BufferGeometry[]>()
  function place(g: T.BufferGeometry, m: Mat, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    g.rotateX(rx)
    g.rotateZ(rz)
    g.rotateY(ry)
    g.translate(x, y, z)
    if (!groups.has(m)) groups.set(m, [])
    groups.get(m)!.push(g)
  }
  const box = (m: Mat, x: number, y: number, z: number, w: number, h: number, d: number, rz = 0, ry = 0) =>
    place(new T.BoxGeometry(w, h, d), m, x, y, z, 0, ry, rz)
  const cylinder = (
    m: Mat,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    rt = r,
    rx = 0,
    rz = 0,
  ) => place(new T.CylinderGeometry(rt, r, h, 24), m, x, y, z, rx, 0, rz)
  const ring = (m: Mat, x: number, y: number, z: number, r: number, t: number, rx = 0, ry = 0) =>
    place(new T.TorusGeometry(r, t, 7, 40), m, x, y, z, rx, ry)
  const plank = (x: number, z: number, w: number, d: number, y: number) => box(oak, x, y, z, w, 0.08, d)
  const ground = new T.PlaneGeometry(7.8, 6.9)
  const u = ground.getAttribute('uv')
  for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2, u.getY(i) * 5)
  place(ground, dark, 0, -0.865, 0, -pi / 2)
  for (const side of [-1, 1]) {
    box(oak, side * 3.66, 0.7, 0, 0.15, 3.2, 6.7)
    for (let i = -2; i < 4; i++) box(dark, side * 3.54, 0.67, i, 0.18, 3.12, 0.14)
    for (const z of [-0.67, 0.67]) box(oak, side * 1.2, -0.468, z, 0.13, 0.79, 0.13)
  }
  box(dark, 0, 0.7, 3.25, 7.3, 3.2, 0.15)
  box(oak, 0, 2.3, 0.25, 7.4, 0.16, 6.5)
  for (let i = -2; i <= 3; i++) box(dark, 0, 2.12, i, 7.32, 0.23, 0.19)
  // Recessed window. The distant harbour is a view outside the solid walls.
  const wall = -2.35
  box(dark, -1.98, 0.68, wall, 3.34, 3.2, 0.18)
  box(oak, 2.96, 0.68, wall, 1.48, 3.2, 0.18)
  box(oak, 0.955, -0.372, wall, 2.54, 1.04, 0.18)
  box(dark, 0.955, 1.985, wall, 2.54, 0.65, 0.18)
  place(new T.PlaneGeometry(14, 7), new T.MeshBasicMaterial({ map: sea, color: 0xfff7ea }), 1, 1.05, -6.4)
  for (let i = 0; i <= 6; i++)
    box(i % 3 ? oak : dark, -0.31 + i * 0.422, 0.92, -2.24, i % 3 ? 0.033 : 0.085, 1.6, 0.11)
  for (let i = 0; i < 4; i++) box(oak, 0.955, 0.158 + 0.502 * i, -2.23, 2.65, i === 0 ? 0.095 : 0.047, 0.13)
  box(teak, 0.94, 0.142, -2.17, 2.75, 0.057, 0.34)
  for (let i = 0; i < 6; i++) box(dark, 0.95, 1.56 + i * 0.039, -2.14, 2.55, 0.02, 0.045)
  for (const x of [-3.38, -1.71, -0.39, 2.29, 3.34]) box(oak, x, 0.65, -2.18, 0.12, 3.2, 0.19)
  // Rear joiner's bench and drawer fronts.
  plank(0, -1.855, 5.8, 0.49, 0.046)
  for (let i = -5; i < 6; i++) {
    const x = i * 0.494
    box(dark, x, -0.42, -1.88, 0.49, 0.83, 0.45)
    for (let k = 0; k < 4; k++) {
      const y = -0.1 - k * 0.188
      box(k % 2 ? oak : teak, x, y, -1.641, 0.47, 0.174, 0.035)
      box(iron, x, y, -1.61, 0.125, 0.05, 0.022)
      cylinder(brass, x, y, -1.584, 0.021, 0.038, 0.018, pi / 2)
    }
  }
  const shade = document.createElement('canvas')
  shade.width = shade.height = 128
  const ctx = shade.getContext('2d')!,
    fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [k, c] of [
    [0, 1],
    [0.38, 0.89],
    [0.6, 0.45],
    [0.82, 0.11],
    [1, 0],
  ])
    fade.addColorStop(k, 'rgba(255,255,255,' + c + ')')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 128, 128)
  const ao = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(shade),
    color: 0x160a03,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  })
  function foot(x: number, y: number, z: number, w: number, d: number) {
    place(new T.PlaneGeometry(w, d), ao, x - w * 0.046, y + 0.00045, z + d * 0.033, -pi / 2)
  }
  function spool(x: number, y: number, z: number, r: number, h: number, m: Mat) {
    foot(x, y, z, r * 3.55, r * 3.18)
    cylinder(dark, x, y + h * 0.5, z, r * 0.6, h)
    for (const a of [y + 0.01, y + h - 0.011]) cylinder(teak, x, a, z, r, 0.02)
    cylinder(m, x, y + h * 0.5, z, r * 0.83, h - 0.04)
    for (let i = 0.022; i < h - 0.017; i += 0.012) ring(m, x, y + i, z, r * 0.81, 0.0059, pi / 2)
    cylinder(black, x, y + h + 0.0003, z, r * 0.24, 0.002)
  }
  function coil(x: number, y: number, z: number, r: number, hang = false) {
    if (!hang) foot(x, y - 0.014, z, r * 3.0, r * 2.8)
    for (let i = 0; i < 7; i++) {
      const g = new T.TorusGeometry(r + i * 0.003, 0.011, 8, 58)
      if (hang) g.scale(0.87, 1.6, 1)
      place(
        g,
        i % 3 ? hempBrown : canvas,
        x + 0.004 * Math.sin(i * 2),
        y + (hang ? 0.004 * Math.cos(i) : 0.012 * i),
        z + (hang ? 0.009 * i : 0),
        hang ? 0 : pi / 2,
        0,
        0.015 * i,
      )
    }
    if (hang) {
      cylinder(brass, x, y + 1.55 * r, z + 0.03, 0.014, 0.13, 0.015, pi / 2)
      for (let i = 0; i < 6; i++) ring(russet, x, y + r * 1.46 + 0.008 * i, z + 0.03, 0.057, 0.005, pi / 2)
    }
  }
  for (const x of [-2.24, 2.76]) {
    for (const y of [0.4, 0.89, 1.38]) {
      box(oak, x, y, -2.023, 1, 0.054, 0.43)
      for (let i = 0; i < 4; i++)
        spool(
          x - 0.375 + i * 0.25,
          y + 0.027,
          -2,
          0.07 + 0.014 * (i % 3),
          0.16 + 0.067 * ((i + Math.round(y * 10)) % 4),
          [green, hempBrown, canvas, russet][i],
        )
    }
  }
  coil(-1.39, 0.75, -2.14, 0.226, true)
  coil(-0.91, 0.71, -2.14, 0.168, true)
  coil(0.47, 0.101, -1.87, 0.21)
  coil(2.25, 0.1, -1.85, 0.15)
  spool(-0.48, 0.09, -1.81, 0.104, 0.22, green)
  spool(-0.7, 0.09, -1.9, 0.092, 0.31, russet)
  // Back ledge outside the work area. Hammer, chisels, coils and ship's lamp.
  const z = -1.07
  plank(0, z, 3.2, 0.42, -0.025)
  box(dark, 0, 0.006, -1.288, 3.2, 0.19, 0.042)
  for (let i = 0; i < 5; i++) {
    const x = 0.22 + i * 0.072
    cylinder(iron, x, 0.137, z, 0.008, 0.19)
    cylinder(i % 2 ? oak : teak, x, 0.273, z, 0.018, 0.135 + i * 0.009, 0.024)
    cylinder(brass, x, 0.212, z, 0.019, 0.025)
    box(iron, x, 0.065, z, 0.028, 0.085, 0.007)
  }
  box(oak, 0.365, 0.154, z, 0.49, 0.067, 0.125)
  for (const x of [0.173, 0.555]) box(dark, x, 0.078, z, 0.039, 0.13, 0.119)
  for (const x of [0.18, 0.55]) cylinder(brass, x, 0.156, z + 0.065, 0.008, 0.007, 0.008, pi / 2)
  cylinder(teak, 0.72, 0.183, z, 0.019, 0.36, 0.015, 0, -0.15)
  box(iron, 0.752, 0.342, z, 0.187, 0.063, 0.055, -0.13)
  box(iron, 0.69, 0.103, z, 0.115, 0.174, 0.125)
  coil(-0.46, 0.03, z, 0.155)
  spool(-0.14, 0.015, z, 0.086, 0.167, hempBrown)
  spool(1.04, 0.015, z, 0.095, 0.239, russet)
  spool(1.25, 0.015, z, 0.091, 0.17, canvas)
  const lx = -0.865
  foot(lx, 0.015, z, 0.43, 0.35)
  foot(0.37, 0.015, z, 0.82, 0.29)
  foot(0.69, 0.015, z, 0.28, 0.29)
  cylinder(iron, lx, 0.06, z, 0.118, 0.083, 0.097)
  cylinder(brass, lx, 0.111, z, 0.09, 0.021, 0.073)
  cylinder(new T.MeshBasicMaterial({ color: 0xffdb94 }), lx, 0.226, z, 0.067, 0.196, 0.053)
  for (const x of [lx - 0.086, lx + 0.086]) cylinder(iron, x, 0.23, z, 0.009, 0.278)
  for (const y of [0.126, 0.2, 0.313]) ring(brass, lx, y, z, 0.069, 0.004, pi / 2)
  cylinder(iron, lx, 0.344, z, 0.121, 0.073, 0.063)
  cylinder(brass, lx, 0.399, z, 0.056, 0.043, 0.041)
  ring(iron, lx, 0.44, z, 0.071, 0.006)
  // The top is exactly at y=0 and spans the whole allowed interaction region.
  box(oak, 0, -0.063, 0, 2.96, 0.12, 1.72)
  const surface = new T.MeshStandardMaterial({
    map: wood,
    color: 0xdebea5,
    bumpMap: wood,
    bumpScale: 0.00045,
    roughness: 0.78,
  })
  place(new T.PlaneGeometry(2.96, 1.72), surface, 0, 0, 0, -pi / 2)
  const lightmap = new T.Mesh(
    new T.PlaneGeometry(2.96, 1.72),
    new T.MeshBasicMaterial({ map: sunlight(), transparent: true, depthWrite: false }),
  )
  lightmap.rotation.x = -pi / 2
  lightmap.position.y = 0.0001
  lightmap.renderOrder = -2
  scene.add(lightmap)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) cylinder(brass, s * 1.424, 0.0001, -0.75 + 0.215 * i, 0.007, 0.0002)
  }
  for (const [mat, list] of groups) {
    const geo = mergeGeometries(list)!
    const m = new T.Mesh(geo, mat)
    // Populate the depth buffer before shading the opaque room behind the
    // bench. The tabletop, fixtures and translucent passes keep their depth.
    if (mat === surface) m.renderOrder = -1
    m.updateMatrix()
    m.matrixAutoUpdate = false
    scene.add(m)
  }
  groups.clear()
  const stand = new T.Group()
  const pillar = new T.Mesh(
    new T.CylinderGeometry(peg.radius, peg.radius, peg.half, 64),
    new T.MeshStandardMaterial({ map: wood, roughness: 0.74 }),
  )
  pillar.position.y = peg.half / 2
  stand.add(pillar)
  for (const y of [0.016, peg.half - 0.019]) {
    const hoop = new T.Mesh(
      new T.CylinderGeometry(peg.radius + 0.00018, peg.radius + 0.00018, 0.015, 64, 1, true),
      brass,
    )
    hoop.position.y = y
    stand.add(hoop)
  }
  const occlusion = new T.Mesh(new T.PlaneGeometry(0.34, 0.29), ao)
  occlusion.rotation.x = -pi / 2
  occlusion.position.set(-0.022, 0.00023, 0.021)
  stand.add(occlusion)
  scene.add(stand)
  const material = hemp()
  const meshes = [braid(96, 3, 12), braid(96, 6, 20), braid(96, 9, 32)]
  const ropeMesh = new T.Mesh(meshes[1].geo, material)
  ropeMesh.frustumCulled = false
  const strip = shadow(96)
  strip.mesh.renderOrder = 1
  scene.add(ropeMesh, strip.mesh)
  let quality = 1,
    shadows = 1,
    oldTick = -1
  function configure(q: number, s: number) {
    quality = q
    shadows = s
    ropeMesh.geometry = meshes[q].geo
    surface.bumpMap = q ? wood : null
    surface.needsUpdate = true
    lightmap.visible = s > 0
    lightmap.material.opacity = s === 2 ? 1 : 0.86
    oldTick = -1
  }
  return {
    configure,
    reset() {
      oldTick = -1
      for (const b of meshes) b.reset()
    },
    draw(r: Rope, camera: T.Camera, post: boolean) {
      stand.visible = post
      if (r.ticks !== oldTick) {
        meshes[quality].update(r.x, r.mat.diameter * 0.5)
        strip.update(r, shadows)
        oldTick = r.ticks
      }
      renderer.render(scene, camera)
    },
  }
}
