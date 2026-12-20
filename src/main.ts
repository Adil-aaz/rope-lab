import { viewer } from './view.ts'
import { dt, type Method } from './physics/model.ts'
import { create, advance, type Scene } from './physics/scenes.ts'
import { MidpointRelease } from './physics/midpoint.ts'
import { metrics } from './physics/metrics.ts'
const el = (s: string) => document.getElementById(s)!
const input = (s: string) => el(s) as HTMLInputElement
const view = viewer(el('view'))
const labels: Record<Scene, [string, string]> = {
  sag: ['Свободный подвес', 'Вращайте сцену мышью, масштабируйте колесом. Сетка служит только ориентиром.'],
  A1: ['Собственный вес', 'Вертикальная верёвка · расчётное удлинение 7,0632 мм'],
  A2: ['Две опоры', 'Растяжение до 1% и 2% · ожидаемая тяга 1 и 2 Н'],
  A3: ['Изгиб консоли', 'Показаны 18 см у зажима · нагрузка 0,25 мН · прогиб 4,86 мм'],
  A4: ['Освобождение', 'Правый конец отпущен · растяжение 2% · начальная энергия 28,8 мДж'],
}
let id: Scene = 'sag',
  method: Method = 'XPBD-block',
  n = 96,
  r = create(id, n, method)
let running = true,
  elapsed = 0,
  prev = performance.now(),
  initial = 0,
  mid: MidpointRelease | null = null
const plot = el('plot') as HTMLCanvasElement,
  pen = plot.getContext('2d')!
const colors = ['#51e6c9', '#ff9a6a', '#bd9cff', '#f5faff']
const trace: number[][] = []
function play(on: boolean) {
  running = on
  el('play').innerHTML =
    '<svg viewBox="0 0 24 24"><path d="' +
    (on ? 'M6 5h4v14H6zm8 0h4v14h-4z' : 'M6 4v16l13-8z') +
    '"/></svg>'
  el('status').textContent = on ? 'Расчёт' : 'Пауза'
  prev = performance.now()
}
function reset() {
  r = create(id, n, method)
  input('damp').disabled = id !== 'A4'
  input('mid').disabled = id !== 'A4' || method !== 'XPBD-block' || input('damp').checked
  mid = input('mid').checked && !input('mid').disabled ? new MidpointRelease(r) : null
  if (id === 'A4' && input('damp').checked) r.drag = 1
  trace.length = 0
  elapsed = 0
  initial = metrics(r).total
  el('title').textContent = labels[id][0]
  el('note').textContent = labels[id][1]
  el('code').textContent =
    (id === 'sag' ? '3D' : id) + '   /   ' + view.backend + (mid ? '   /   MIDPOINT' : '')
  el('methodhint').textContent = method === 'XPBD-block' ? 'совместный' : 'локальный'
  view.home(id, r)
  play(true)
  sample()
  display()
}
function group(s: string, choose: (s: string) => void) {
  const buttons = el(s).querySelectorAll('button')
  for (const b of buttons)
    b.onclick = () => {
      for (const v of buttons) v.classList.toggle('on', b === v)
      choose(b.innerText)
      reset()
    }
}
group('method', (s) => (method = s as Method))
group('grid', (s) => (n = +s))
el('scene').onchange = () => {
  id = input('scene').value as Scene
  input('speed').value = id === 'A4' ? '.025' : id === 'sag' ? '.25' : '1'
  reset()
}
el('play').onclick = () => play(!running)
el('step').onclick = () => {
  play(false)
  tick()
  display()
}
el('reset').onclick = reset
el('home').onclick = () => view.home(id, r)
el('damp').onchange = el('mid').onchange = reset
document.addEventListener('visibilitychange', () => {
  if (document.hidden) play(false)
})
function sample() {
  const q = metrics(r)
  trace.push([q.kinetic, q.axial, q.bending, q.total])
  if (trace.length > 481) trace.shift()
}
function tick() {
  if (mid) mid.advance(r)
  else advance(r, id)
  if (r.ticks % 8 === 0) sample()
}
const fmt = (a: number, k = 3) => a.toFixed(k).replace('.', ',')
const row = (name: string, value: string) =>
  '<div class="row"><span>' + name + '</span><span class="value">' + value + '</span></div>'
function display() {
  const q = metrics(r)
  el('time').textContent = fmt(r.time, 4) + ' с'
  el('time').dataset.ticks = String(r.ticks)
  const probe = mid && r.ticks ? metrics(mid.stage) : q
  let lead = row('Длина оси', fmt(q.length, 5) + ' м')
  if (id === 'A3') lead = row('Прогиб конца', fmt(-r.x[3 * r.n + 1] * 1000) + ' мм')
  if (id === 'A1' || id === 'A2') lead = row('Удлинение', fmt((q.length - r.mat.length) * 1000) + ' мм')
  if (id === 'A4')
    lead = row('Баланс с учётом потерь', fmt((100 * (q.total - initial + r.lost)) / initial, 5) + ' %')
  el('readings').innerHTML =
    lead +
    row('Осевая сила у опоры', fmt(q.left, 4) + ' Н') +
    row('Макс. |деформация|', fmt(100 * q.strain, 4) + ' %') +
    row('Невязка длины', probe.residual === null || !r.ticks ? '—' : probe.residual.toExponential(2))
  const vals = [q.kinetic, q.axial, q.bending, q.total]
  el('energy').innerHTML = ['Кинетическая', 'Растяжение', 'Изгиб', 'Всего, включая mgh']
    .map((t, i) => row('<i style="background:' + colors[i] + '"></i>' + t, fmt(vals[i] * 1000, 4)))
    .join('')
  const low = Math.min(0, ...trace.flat()),
    hi = Math.max(1e-12, ...trace.flat())
  pen.clearRect(0, 0, 640, 120)
  for (let i = 0; i < 4; i++) {
    pen.strokeStyle = colors[i]
    pen.lineWidth = 3
    pen.beginPath()
    trace.forEach((q, j) =>
      pen.lineTo((j * 640) / Math.max(trace.length - 1, 2), 115 - ((q[i] - low) / (hi - low)) * 110),
    )
    pen.stroke()
  }
}
let then = performance.now(),
  frames = 0,
  steps = 0
function frame(t: number) {
  if (running) {
    elapsed += Math.min(0.08, Math.max(0, (t - prev) / 1000)) * Number(input('speed').value)
    let count = 0
    while (elapsed >= dt && count++ < 96) {
      tick()
      elapsed -= dt
      steps++
    }
    if (elapsed > 0.1) elapsed = 0.1
  }
  prev = t
  if (frames % 3 === 0 || !running) display()
  view.draw(r, input('points').checked)
  frames++
  if (t - then > 600) {
    el('perf').textContent =
      Math.round((frames * 1000) / (t - then)) +
      ' FPS  /  ' +
      fmt((steps * dt * 1000) / (t - then), 2) +
      '× факт.'
    frames = steps = 0
    then = t
  }
  requestAnimationFrame(frame)
}
reset()
requestAnimationFrame(frame)
