import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Rope } from './physics/model.ts'
import type { Scene } from './physics/scenes.ts'

export function viewer(host: HTMLElement) {
  const scene = new THREE.Scene(),
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 30)
  const canvas = document.createElement('canvas')
  host.append(canvas)
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
  const render = gl ? new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true }) : null
  const ctx = render ? null : canvas.getContext('2d')!
  const controls = new OrbitControls(camera, canvas)
  controls.minZoom = 0.35
  controls.maxZoom = 12
  const grid = new THREE.GridHelper(8, 40, 0x557280, 0x486878)
  grid.material.transparent = true
  grid.material.opacity = 0.22
  scene.add(grid)
  const geometry = new THREE.BufferGeometry()
  const positions = new THREE.BufferAttribute(new Float32Array(385 * 3), 3)
  geometry.setAttribute('position', positions)
  const nodes = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ color: 0xf2fcff, size: 3, sizeAttenuation: false }),
  )
  nodes.frustumCulled = false
  nodes.material.depthTest = false
  nodes.renderOrder = 3
  const body = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 8),
    new THREE.MeshBasicMaterial(),
    384,
  )
  body.frustumCulled = false
  const joint = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffce75 }),
    3,
  )
  joint.frustumCulled = false
  scene.add(nodes, body, joint)
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    dir = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0)
  const pose = new THREE.Object3D(),
    cold = new THREE.Color(0x36dac8),
    hot = new THREE.Color(0xff7846),
    color = cold.clone()
  let height = 2,
    width = 0,
    H = 0,
    sceneId: Scene = 'sag'
  function resize() {
    const W = host.clientWidth,
      h = host.clientHeight
    if (width === W && H === h) return
    width = W
    H = h
    const ratio = W / h,
      hh = height * Math.max(1, 1.5 / ratio)
    camera.top = hh / 2
    camera.bottom = -hh / 2
    camera.left = (-hh * ratio) / 2
    camera.right = (hh * ratio) / 2
    camera.updateProjectionMatrix()
    const px = Math.min(devicePixelRatio, 2)
    if (render) {
      render.setPixelRatio(px)
      render.setSize(W, h, false)
    } else {
      canvas.width = W * px
      canvas.height = h * px
      ctx!.setTransform(px, 0, 0, px, 0, 0)
    }
  }
  function home(id: Scene, r: Rope) {
    sceneId = id
    const v = id === 'A1',
      bend = id === 'A3',
      sag = id === 'sag'
    height = v ? 2.75 : bend ? 0.205 : 1.33
    const center = controls.target
    center.set(
      v ? 0 : bend ? 1.346 : sag ? r.x[3 * r.n] / 2 : 0.73,
      v ? -0.74 : sag ? -0.18 : bend ? -0.005 : 0,
      0,
    )
    grid.position.set(bend ? 1.35 : 0, v ? -1.67 : sag ? -0.62 : bend ? -0.048 : -0.32, 0)
    grid.scale.setScalar(bend ? 0.1 : 1)
    camera.position.copy(center).add(new THREE.Vector3(sag ? 0.64 : 0, sag ? 1.05 : 0.36, 3.8))
    camera.zoom = 1
    width = 0
    resize()
    controls.update()
  }
  function point(p: THREE.Vector3) {
    const q = p.clone().project(camera)
    return [((1 + q.x) * width) / 2, ((1 - q.y) * H) / 2]
  }
  function draw(r: Rope, particles: boolean) {
    resize()
    controls.update()
    camera.updateMatrixWorld()
    const size = (camera.top - camera.bottom) / (H * camera.zoom)
    const radius = sceneId === 'A3' ? 0.0014 : 0.006
    if (ctx) {
      ctx.clearRect(0, 0, width, H)
      ctx.strokeStyle = '#38516066'
      ctx.lineWidth = 1
      for (let i = -15; i <= 15; i++) {
        const d = grid.scale.x * 0.2
        for (let k = 0; k < 2; k++) {
          const start = point(a.set((k ? i : -15) * d, 0, (k ? -15 : i) * d).add(grid.position))
          const end = point(b.set((k ? i : 15) * d, 0, (k ? 15 : i) * d).add(grid.position))
          ctx.beginPath()
          ctx.moveTo(start[0], start[1])
          ctx.lineTo(end[0], end[1])
          ctx.stroke()
        }
      }
    }
    geometry.setDrawRange(0, r.n + 1)
    nodes.visible = particles
    nodes.material.size = Math.max(1, (3 * 96) / r.n)
    positions.array.set(r.x)
    positions.needsUpdate = true
    body.count = r.n
    for (let i = 0; i < r.n; i++) {
      a.fromArray(r.x, 3 * i)
      b.fromArray(r.x, 3 * i + 3)
      dir.subVectors(b, a)
      const length = dir.length()
      pose.position.lerpVectors(a, b, 0.5)
      pose.quaternion.setFromUnitVectors(up, dir.normalize())
      pose.scale.set(radius, length + radius * 0.05, radius)
      pose.updateMatrix()
      color.copy(cold).lerp(hot, THREE.MathUtils.clamp((length / r.l - 1) / 0.02, 0, 1))
      body.setMatrixAt(i, pose.matrix)
      body.setColorAt(i, color)
      if (ctx) {
        const [x, y] = point(a),
          [u, v] = point(b)
        ctx.strokeStyle = color.getStyle()
        ctx.lineWidth = (radius * 2) / size
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(u, v)
        ctx.stroke()
      }
    }
    let pins = 0
    for (let i = 0; i <= r.n; i++) {
      const pin = !r.w[i] && (i === 0 || i === r.root || i === r.n)
      a.fromArray(r.x, 3 * i)
      const R = Math.max(radius * 2.5, 6 * size)
      if (pin) {
        pose.position.copy(a)
        pose.scale.setScalar(R)
        pose.updateMatrix()
        joint.setMatrixAt(pins++, pose.matrix)
      }
      if (ctx && (pin || particles)) {
        const [x, y] = point(a)
        ctx.fillStyle = pin ? '#ffce75' : 'white'
        ctx.beginPath()
        ctx.arc(x, y, pin ? R / size : 1.7, 0, 2 * Math.PI)
        ctx.fill()
      }
    }
    body.instanceMatrix.needsUpdate = true
    body.instanceColor!.needsUpdate = true
    joint.count = pins
    joint.instanceMatrix.needsUpdate = true
    if (render) render.render(scene, camera)
  }
  return { home, draw, backend: render ? 'WebGL 2' : 'CPU 3D' }
}
