import { workshop } from './game/workshop.ts'
import { peg } from './physics/manipulation.ts'
import * as THREE from 'three'
import { Rig, type Angle } from './camera.ts'
import { compass } from './compass.ts'
import type { Rope } from './physics/model.ts'
import type { Scene } from './physics/scenes.ts'
import type { Bench } from './physics/manipulation.ts'
import { isSample } from './physics/bundle.ts'
import { box, post, type Trial } from './physics/experiments.ts'
import type { Contact } from './physics/contact.ts'
import { SelfContact } from './physics/self.ts'
import { scenarios, type SelfScene } from './physics/selfScenes.ts'

export function viewer(host: HTMLElement) {
  const scene = new THREE.Scene()
  const canvas = document.createElement('canvas')
  host.append(canvas)
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
  const render = gl ? new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true }) : null
  const ctx = render ? null : canvas.getContext('2d')!
  const rig = new Rig(canvas),
    controls = rig.controls
  const orient = compass(document.getElementById('compass') as HTMLCanvasElement)
  const obstacle = new THREE.Box3(
    new THREE.Vector3(-0.27, -0.14, -0.27),
    new THREE.Vector3(0.27, 0.14, 0.27),
  )
  const panel = document.getElementById('cameraPanel')!
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      rig.cancel()
      if (controls.enabled) canvas.dataset.action = e.button === 2 || e.shiftKey ? 'pan' : 'orbit'
    },
    true,
  )
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(event, () => delete canvas.dataset.action, true)
  const grid = new THREE.GridHelper(8, 40, 0x557280, 0x486878)
  grid.material.transparent = true
  grid.material.opacity = 0.215
  grid.material.depthWrite = false
  scene.add(grid)
  if (post.kind !== 'cylinder' || box.kind !== 'box') throw Error('Invalid demo geometry')
  function solid(g: THREE.BufferGeometry) {
    const object = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x344f64, roughness: 0.85 }))
    const lines = new THREE.LineSegments(
      new THREE.EdgesGeometry(g, 15),
      new THREE.LineBasicMaterial({ color: 0x85a9ba }),
    )
    object.add(lines)
    scene.add(object)
    return object
  }
  const cylinder = solid(new THREE.CylinderGeometry(post.radius, post.radius, 2 * post.half, 96))
  const block = solid(new THREE.BoxGeometry(box.halfX * 2, box.half * 2, box.halfZ * 2))
  scene.add(new THREE.HemisphereLight(0xd5eeff, 0x678397, 1.45))
  const light = new THREE.DirectionalLight(0xffffff, 2)
  light.position.set(-3, 4, 1)
  scene.add(light)
  const markers = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffce75 }),
    4096,
  )
  const vectors = new THREE.BufferGeometry()
  const segments = new THREE.BufferAttribute(new Float32Array(2048 * 18), 3)
  vectors.setAttribute('position', segments)
  const arrows = new THREE.LineSegments(
    vectors,
    new THREE.LineBasicMaterial({ color: 0xff83ac, depthTest: false }),
  )
  arrows.frustumCulled = false
  arrows.renderOrder = 5
  scene.add(arrows)
  const bead = new THREE.Mesh(
    new THREE.SphereGeometry(0.015, 16, 10),
    new THREE.MeshBasicMaterial({ color: 0x48bfff }),
  )
  markers.frustumCulled = false
  scene.add(markers, bead)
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
    new THREE.CylinderGeometry(1, 1, 1, 12),
    new THREE.MeshLambertMaterial(),
    384,
  )
  body.frustumCulled = false
  // A single projected strip on the floor. Its width and opacity
  // follow height above the plane. It never participates in picking.
  const shadeGeometry = new THREE.BufferGeometry()
  const shadePos = new THREE.BufferAttribute(new Float32Array(385 * 3 * 3), 3)
  const shadeTint = new THREE.BufferAttribute(new Float32Array(385 * 3 * 4), 4)
  const indices: number[] = []
  for (let j = 0; j < 384 * 3; j += 3)
    for (const k of [j, j + 1]) indices.push(k, k + 1, k + 3, k + 3, k + 1, k + 4)
  shadeGeometry.setIndex(indices)
  shadeGeometry.setAttribute('position', shadePos)
  shadeGeometry.setAttribute('color', shadeTint)
  const shade = new THREE.Mesh(
    shadeGeometry,
    new THREE.MeshBasicMaterial({
      transparent: true,
      vertexColors: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  shade.frustumCulled = false
  shade.material.forceSinglePass = true
  scene.add(shade)
  const joint = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffce75 }),
    8,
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
    sceneId: Scene | Trial | SelfScene | Bench = 'sag'
  let room: ReturnType<typeof workshop> | undefined
  let game = false,
    quality = 1
  const bollard = new THREE.Mesh(
    new THREE.CylinderGeometry(peg.radius, peg.radius, peg.half, 40),
    new THREE.MeshLambertMaterial({ color: 0xae8d64 }),
  )
  bollard.position.y = peg.half / 2
  scene.add(bollard)
  function configure(active: boolean, q: number, shadows: number, sensitivity: number) {
    game = rig.workshop = active
    rig.perspective.near = game ? 0.008 : 0.001
    rig.perspective.updateProjectionMatrix()
    quality = q
    controls.rotateSpeed = 0.56 * (game ? sensitivity : 1)
    controls.maxPolarAngle = game ? Math.PI * 0.497 : Math.PI - 0.00001
    controls.maxDistance = game ? 1.79 : 80
    if (active && render) {
      room ??= workshop(render)
      room.configure(q, shadows)
    }
    width = 0
    resize()
  }
  function resize() {
    const W = host.clientWidth,
      h = host.clientHeight
    if (width === W && H === h) return
    width = W
    H = h
    if (!W || !h) return
    rig.resize(W / h)
    const px = game
      ? [0.72, 1, Math.min(1.4, Math.max(devicePixelRatio, 1.18))][quality]
      : Math.min(devicePixelRatio, 2)
    if (render) {
      render.setPixelRatio(px)
      render.setSize(W, h, false)
    } else {
      canvas.width = W * px
      canvas.height = h * px
      ctx!.setTransform(px, 0, 0, px, 0, 0)
    }
  }
  function home(id: Scene | Trial | SelfScene | Bench, r: Rope) {
    resize()
    const camera = rig.camera
    sceneId = id
    const v = id === 'A1',
      bend = id === 'A3',
      sag = id === 'sag'
    height = v ? 2.75 : bend ? 0.205 : 1.33
    const center = new THREE.Vector3()
    center.set(
      v ? 0 : bend ? 1.346 : sag ? r.x[3 * r.n] / 2 : 0.73,
      v ? -0.74 : sag ? -0.18 : bend ? -0.005 : 0,
      0,
    )
    grid.position.set(bend ? 1.35 : 0, v ? -1.67 : sag ? -0.62 : bend ? -0.048 : -0.32, 0)
    grid.scale.setScalar(bend ? 0.1 : 1)
    camera.position.copy(center).add(new THREE.Vector3(sag ? 0.64 : 0, sag ? 1.05 : 0.36, 3.8))
    bollard.visible = id === 'bollard'
    cylinder.visible = id === 'wrap'
    block.visible = id === 'box' || id === 'table'
    bead.visible = id === 'wrap'
    if (id === 'wrap' || id === 'floor' || id === 'box') {
      const wrap = id === 'wrap'
      height = wrap ? 1.08 : 1.24
      grid.position.set(0, wrap ? -0.245 : id === 'floor' ? 0 : -0.35, 0)
      grid.scale.setScalar(0.5)
      center.set(0, id === 'floor' ? 0.07 : 0, wrap ? -0.098 : 0.065)
      camera.position
        .copy(center)
        .add(wrap ? new THREE.Vector3(0.24, 5, 2.5) : new THREE.Vector3(1.1, 1.65, 3.8))
    }
    const self = scenarios.includes(id as SelfScene)
    if (self) {
      const parallel = id === 'parallel' || id === 'slide',
        coil = id === 'many'
      height = id === 'slide' ? 0.86 : parallel ? 0.62 : coil ? 0.36 : 0.86
      center.set(parallel ? -0.075 : 0, coil ? 0 : id === 'slide' ? 0.08 : parallel ? 0.02 : -0.085, 0)
      grid.scale.setScalar(0.25)
      grid.position.y = coil ? -0.125 : parallel ? -0.15 : -0.27
      camera.position
        .copy(center)
        .add(
          parallel
            ? new THREE.Vector3(0.4, 1, 4)
            : coil
              ? new THREE.Vector3(3, 1, 1.2)
              : new THREE.Vector3(id === 'cross' ? 3 : 1.3, 1.8, 3.8),
        )
    }
    if (id === 'dual' || id === 'bollard' || id === 'hands' || id === 'thread' || id === 'table') {
      const loop = id === 'thread',
        table = id === 'table'
      height = loop ? 0.8 : table ? 1.32 : 1.36
      center.set(loop ? 0.19 : 0, loop ? 0.185 : table ? 0.06 : 0.08, 0)
      grid.position.set(0, table ? -0.19 : 0, 0)
      grid.scale.setScalar(loop ? 0.25 : 0.5)
      camera.position
        .copy(center)
        .add(
          loop
            ? new THREE.Vector3(0.17, 0.18, 1)
            : table
              ? new THREE.Vector3(0.4, 1.6, 1.15)
              : new THREE.Vector3(0.5, 0.89, 1.4),
        )
    }
    if (isSample(id)) {
      const hanging = id === 'hanging',
        pull = id === 'tension' || id === 'relax'
      height = hanging ? 2.06 : pull ? 1.42 : id === 'turns' ? 0.39 : id === 'loose' ? 0.55 : 0.56
      center.set(pull ? -0.5 : 0, hanging ? 0.84 : 0.025, pull ? 0.06 : 0)
      grid.position.set(0, 0, 0)
      grid.scale.setScalar(hanging || pull ? 0.5 : 0.2)
      camera.position
        .copy(center)
        .add(hanging ? new THREE.Vector3(0.45, 0.45, 3) : new THREE.Vector3(0.3, 1, 0.96))
    }
    markers.material.depthTest = !self
    markers.renderOrder = self ? 4 : 0
    nodes.material.depthTest = true
    shade.visible = id === 'dual' || id === 'bollard' || id === 'hands' || id === 'thread' || id === 'floor'
    if (game) {
      room?.reset()
      rig.switchLens(true)
      rig.home(center.set(0, 0.105, 0), new THREE.Vector3(0.135, 0.39, 1), 1.045)
    } else rig.home(center, camera.position.clone().sub(center), height)
    orient(camera)
    panel.dataset.angle = 'home'
  }
  function point(p: THREE.Vector3) {
    const q = p.clone().project(rig.camera)
    return [((1 + q.x) * width) / 2, ((1 - q.y) * H) / 2]
  }
  function draw(
    r: Rope,
    particles: boolean,
    contact: Contact | SelfContact | null,
    show: boolean,
    normals: boolean,
  ) {
    resize()
    rig.update()
    const camera = rig.camera
    if (game && room) {
      room.draw(r, camera, sceneId === 'bollard')
      return
    }
    orient(camera)
    const size = rig.span / H
    panel.dataset.moving = String(!!rig.flight)
    const projection = document.getElementById('projection')!
    const lens = camera === rig.perspective ? 'Перспектива' : 'Ортография'
    if (projection.textContent !== lens) projection.textContent = lens
    const radius = sceneId === 'A3' ? 0.0014 : 0.006
    if (ctx) {
      ctx.clearRect(0, 0, width, H)
      ctx.strokeStyle = '#38516066'
      ctx.lineWidth = 1
      for (let i = -15; i <= 15; i++) {
        const d = grid.scale.x * 0.2
        for (let k = 0; k < 2; k++) {
          a.set((k ? i : -15) * d, 0, (k ? -15 : i) * d).add(grid.position)
          b.set((k ? i : 15) * d, 0, (k ? 15 : i) * d).add(grid.position)
          const za = -dir.copy(a).applyMatrix4(camera.matrixWorldInverse).z,
            zb = -dir.copy(b).applyMatrix4(camera.matrixWorldInverse).z
          if (Math.max(za, zb) <= camera.near) continue
          if (za < camera.near) a.lerp(b, (camera.near - za) / (zb - za))
          if (zb < camera.near) b.lerp(a, (camera.near - zb) / (za - zb))
          const start = point(a),
            end = point(b)
          ctx.beginPath()
          ctx.moveTo(start[0], start[1])
          ctx.lineTo(end[0], end[1])
          ctx.stroke()
        }
      }
    }
    if (ctx) {
      // Wireframe projection for environments without WebGL.
      for (const shape of [cylinder, block])
        if (shape.visible) {
          const attr = (shape.children[0] as THREE.LineSegments).geometry.getAttribute('position')
          ctx.strokeStyle = '#85a9ba'
          ctx.lineWidth = 1.5
          ctx.beginPath()
          for (let i = 0; i < attr.count; i += 2) {
            const p = point(a.fromBufferAttribute(attr, i)),
              q = point(a.fromBufferAttribute(attr, i + 1))
            ctx.moveTo(p[0], p[1])
            ctx.lineTo(q[0], q[1])
          }
          ctx.stroke()
        }
    }
    geometry.setDrawRange(0, r.n + 1)
    nodes.visible = particles
    nodes.material.size = Math.max(1, (3 * 96) / r.n)
    // Put particle dots on the facing surface. The opaque rope can
    // then hide dots on the far strand without hiding its own dots.
    if (particles)
      for (let i = 0; i <= r.n; i++) {
        a.fromArray(r.x, i * 3)
        if (camera === rig.perspective) dir.subVectors(camera.position, a).normalize()
        else dir.copy(camera.position).sub(controls.target).normalize()
        a.addScaledVector(dir, radius * 1.04)
        positions.setXYZ(i, a.x, a.y, a.z)
      }
    positions.needsUpdate = true
    shade.visible =
      (isSample(sceneId) ||
        sceneId === 'dual' ||
        sceneId === 'hands' ||
        sceneId === 'thread' ||
        sceneId === 'floor') &&
      !!contact &&
      'floorEnabled' in contact &&
      !!contact.floorEnabled
    if (shade.visible) {
      shadeGeometry.setDrawRange(0, r.n * 12)
      for (let i = 0; i <= r.n; i++) {
        const j = 3 * i,
          l = Math.max(0, j - 3),
          h = Math.min(r.n * 3, j + 3)
        const dy = Math.max(0, r.x[j + 1] - 0.006),
          x = r.x[j] + dy * 0.22,
          z = r.x[j + 2] - dy * 0.1
        const dx = r.x[h] - r.x[l] + 0.22 * (r.x[h + 1] - r.x[l + 1]),
          dz = r.x[h + 2] - r.x[l + 2] - 0.1 * (r.x[h + 1] - r.x[l + 1])
        const w = (0.012 + 0.065 * dy) / (Math.hypot(dx, dz) || 1)
        for (let k = -1; k <= 1; k++) {
          shadePos.setXYZ(j + k + 1, x + k * w * dz, 0.0001, z - k * w * dx)
          shadeTint.setXYZW(j + k + 1, 0, 0.002, 0.006, k ? 0 : 0.74 / (1 + dy * 8))
        }
      }
      shadePos.needsUpdate = shadeTint.needsUpdate = true
    }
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
        const depth = -dir.copy(pose.position).applyMatrix4(camera.matrixWorldInverse).z
        if (depth <= camera.near) continue
        ctx.lineWidth = ((radius * 2) / size) * (camera === rig.perspective ? rig.distance / depth : 1)
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(u, v)
        ctx.stroke()
      }
    }
    let pins = 0
    for (let i = 0; i <= r.n; i++) {
      const pin = !r.w[i] && (i === 0 || i === r.root || i === r.n || sceneId === 'thread')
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
    markers.count = 0
    function mark(j: number, t: number, R: number) {
      pose.position.fromArray(r.x, j)
      if (t) pose.position.lerp(b.fromArray(r.x, j + 3), t)
      pose.scale.setScalar(R)
      pose.updateMatrix()
      markers.setMatrixAt(markers.count++, pose.matrix)
      if (ctx) {
        const [x, y] = point(pose.position)
        ctx.fillStyle = '#ffce75'
        ctx.beginPath()
        ctx.arc(x, y, R / size, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    let vertices = 0
    if (contact instanceof SelfContact) {
      const side = new THREE.Vector3(),
        tip = new THREE.Vector3(),
        wing = new THREE.Vector3()
      const line = (p: THREE.Vector3, q: THREE.Vector3) => {
        segments.setXYZ(vertices++, p.x, p.y, p.z)
        segments.setXYZ(vertices++, q.x, q.y, q.z)
        if (ctx) {
          ctx.strokeStyle = '#ff83ac'
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.moveTo(...(point(p) as [number, number]))
          ctx.lineTo(...(point(q) as [number, number]))
          ctx.stroke()
        }
      }
      for (const hit of contact.active.slice(0, 2048)) {
        if (show) {
          mark(3 * hit.i, hit.s, 0.0046)
          mark(3 * hit.j, hit.t, 0.0046)
        }
        if (normals) {
          a.fromArray(r.x, 3 * hit.j).lerp(b.fromArray(r.x, 3 * hit.j + 3), hit.t)
          dir.set(hit.nx, hit.ny, hit.nz)
          tip.copy(a).addScaledVector(dir, 0.052)
          side.crossVectors(dir, camera.getWorldDirection(wing)).normalize()
          line(a, tip)
          for (const sign of [-1, 1])
            line(
              tip,
              wing
                .copy(tip)
                .addScaledVector(dir, -0.01)
                .addScaledVector(side, sign * 0.005),
            )
        }
      }
    } else if (show && contact) for (const hit of contact.active) mark(3 * hit.first, hit.t, 0.008)
    vectors.setDrawRange(0, vertices)
    segments.needsUpdate = true
    markers.instanceMatrix.needsUpdate = true
    bead.position.fromArray(r.x, (3 * r.n) / 2)
    if (ctx && bead.visible) {
      const [x, y] = point(bead.position)
      ctx.fillStyle = '#48bfff'
      ctx.beginPath()
      ctx.arc(x, y, 0.015 / size, 0, Math.PI * 2)
      ctx.fill()
    }
    joint.instanceMatrix.needsUpdate = true
    if (render) render.render(scene, camera)
  }
  controls.addEventListener('start', () => {
    panel.dataset.angle = 'custom'
    canvas.style.cursor = 'grabbing'
  })
  controls.addEventListener('end', () => {
    canvas.style.cursor = ''
  })
  function preset(r: Rope, id: string) {
    if (!controls.enabled) return
    if (id === 'projection') rig.switchLens(rig.camera !== rig.perspective)
    else if (id === 'home') rig.reset()
    else rig.focus(r, id === 'focus' ? undefined : (id as Angle))
    if (id !== 'projection' && id !== 'focus') panel.dataset.angle = id
  }
  return {
    configure,
    home,
    draw,
    canvas,
    rig,
    controls,
    point,
    preset,
    get obstacle() {
      if (sceneId === 'bollard') {
        bollard.updateMatrixWorld()
        return bollard
      }
      return block.visible ? obstacle : undefined
    },
    get calls() {
      return render?.info.render.calls ?? 0
    },
    backend: render ? 'WebGL 2' : 'CPU 3D',
  }
}
