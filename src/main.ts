import { viewer } from './view.ts'
import { dt, type Method } from './physics/model.ts'
import { create, advance, type Scene } from './physics/scenes.ts'
import { MidpointRelease } from './physics/midpoint.ts'
import { metrics } from './physics/metrics.ts'
import { demo, load, type Trial } from './physics/experiments.ts'
import type { Contact } from './physics/contact.ts'
import { scenarios, sceneC, type SelfScene } from './physics/selfScenes.ts'
import { SelfContact } from './physics/self.ts'
import { bench, benches, Manipulation, type Bench } from './physics/manipulation.ts'
import { pointer } from './pointer.ts'
type Mode = Scene | Trial | SelfScene | Bench
function isBench(id: Mode): id is Bench {
  return benches.includes(id as Bench)
}
function isSelf(id: Mode): id is SelfScene {
  return scenarios.includes(id as SelfScene)
}
function isTrial(id: Mode): id is Trial {
  return id === 'floor' || id === 'wrap' || id === 'box'
}
const el = (s: string) => document.getElementById(s)!
const input = (s: string) => el(s) as HTMLInputElement
const view = viewer(el('view'))
const labels: Record<Mode, [string, string]> = {
  hands: [
    'Свободная верёвка',
    'Потяните верёвку мышью. Клавиши A и B закрепляют концы, Esc снимает захват.',
  ],
  thread: [
    'Продевание в петлю',
    'Захватите B. Колесом вверх подведите к себе, затем ведите в центр и прокрутите вниз от себя. Жёлтым отмечены зажимы.',
  ],
  table: ['Контакт на коробке', 'Потяните верхнюю ветвь. Следите за трением на грани и в месте скрещения.'],
  loop: [
    'Формирование петли',
    'Ветви сближаются под нагрузкой. Жёлтые точки отмечают пару, розовая стрелка показывает нормаль.',
  ],
  cross: ['Скрещение', 'Концы закреплены. Две ветви прижаты друг к другу поперечной нагрузкой.'],
  parallel: [
    'Параллельные ветви',
    'Распределённая нагрузка прижимает прямые участки. Поверните сцену мышью, чтобы осмотреть контакт.',
  ],
  slide: [
    'Продольное скольжение',
    'В начале материал движется со скоростью 0,4 м/с вдоль оси. Сравните ход свободных концов при разном трении.',
  ],
  many: [
    'Контакт витков',
    'Внешние витки сжимаются вдоль общей оси. Каждая стрелка соответствует активной паре сегментов.',
  ],
  wrap: [
    'Обвод стойки',
    'Две тяги по 0,25 Н · начальная скорость 0,36 м/с. Голубая метка движется с материалом.',
  ],
  floor: [
    'Падение и скольжение',
    'Высота 180 мм. От 0,4 до 0,6 с действует поперечная сила 0,6 Н. Затем верёвка свободна.',
  ],
  box: [
    'Кромки коробки',
    'Падение с боковой скоростью 0,3 м/с. Участки за кромками провисают под своим весом.',
  ],
  sag: ['Свободный подвес', 'Вращайте сцену мышью, масштабируйте колесом. Сетка служит только ориентиром.'],
  A1: ['Собственный вес', 'Вертикальная верёвка · расчётное удлинение 7,0632 мм'],
  A2: ['Две опоры', 'Растяжение до 1% и 2% · ожидаемая тяга 1 и 2 Н'],
  A3: ['Изгиб консоли', 'Показаны 18 см у зажима · нагрузка 0,25 мН · прогиб 4,86 мм'],
  A4: ['Освобождение', 'Правый конец отпущен · растяжение 2% · начальная энергия 28,8 мДж'],
}
let id: Mode = 'hands',
  method: Method = 'XPBD-block',
  n = 96,
  r = sceneC('loop', n).r
let contact: Contact | SelfContact | null = null
const hand = pointer(
  view,
  () => (contact instanceof Manipulation ? { r, c: contact } : null),
  () => r,
)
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
  if (!on) display()
  prev = performance.now()
}
function reset() {
  hand.release()
  for (const key of ['anchors', 'handles']) el(key).hidden = !isBench(id)
  el('grabHint').hidden = !isBench(id)
  el('legend').hidden = isBench(id)
  if (isTrial(id) || isSelf(id) || isBench(id)) {
    const trial = isBench(id) ? bench(id, n) : isSelf(id) ? sceneC(id, n) : demo(id, n)
    r = trial.r
    contact = trial.c
    const [s, k] = input('friction').value.split(',').map(Number)
    contact.staticMu = s
    contact.kineticMu = k
  } else {
    r = create(id, n, method)
    contact = null
  }
  for (const name of ['legacy', 'dampLabel', 'midLabel']) el(name).hidden = !!contact
  for (const name of ['contactOptions', 'markers']) el(name).hidden = !contact
  el('normalLabel').hidden = !(isSelf(id) || isBench(id))
  el('pairLabel').textContent = isSelf(id) || isBench(id) ? 'Пары' : 'Контакты'
  el('contactLegend').innerHTML = '<i></i>' + (contact ? 'Контакт' : 'Фиксация')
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
    (isBench(id) ? '02D' : isSelf(id) ? '02C' : contact ? '02B' : id === 'sag' ? '3D' : id) +
    '   /   ' +
    view.backend +
    (mid ? '   /   MIDPOINT' : '')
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
  id = input('scene').value as Mode
  input('speed').value =
    id === 'A4' ? '.025' : isSelf(id) ? '.1' : id === 'sag' || isTrial(id) ? '.25' : '1'
  reset()
}
function horizon() {
  if (isBench(id)) return Infinity
  if (isSelf(id)) return 0.4
  return id === 'wrap' && contact?.staticMu === 0 ? 0.7 : 2
}
el('play').onclick = () => {
  if (!running && contact && r.time >= horizon()) reset()
  else play(!running)
}
el('step').onclick = () => {
  play(false)
  tick()
  display()
}
el('reset').onclick = reset
el('friction').onchange = reset
for (const b of el('cameraPanel').querySelectorAll('button')) b.onclick = () => view.preset(r, b.id)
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
  if (contact) {
    if (id === 'floor') load(r, r.time >= 0.4 && r.time < 0.6 ? 6 : 0)
    try {
      contact.advance(r)
    } catch (error) {
      play(false)
      elapsed = 0
      el('note').textContent = 'Шаг остановлен: ' + String(error)
      return
    }
    if (r.time >= horizon()) play(false)
  } else if (mid) mid.advance(r)
  else if (!isTrial(id) && !isSelf(id) && !isBench(id)) advance(r, id)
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
    contact instanceof Manipulation
      ? row('Усилие захвата', fmt(contact.force) + ' Н') +
        row('Опора · самоконтакт', contact.support.count + ' · ' + contact.count) +
        row('Пик деформации', fmt(100 * contact.peakStrain, 2) + ' %') +
        row('Пик проникновения', fmt(contact.maxDepth * 1000, 4) + ' мм') +
        row('Потери трения', fmt(1000 * (contact.D + contact.support.D)) + ' мДж') +
        row('Скорость RMS', fmt(q.rms) + ' м/с')
      : contact
        ? row(
            isSelf(id) ? 'Пары · обе точки внутри' : 'Контакты · внутри рёбер',
            contact.count + ' · ' + contact.interior,
          ) +
          row(
            'Покой · скольжение',
            contact.staticMu === 0 ? 'без трения' : contact.stuck + ' · ' + contact.sliding,
          ) +
          row('Сумма нормальных сил', fmt(contact.load) + ' Н') +
          row('Сумма сил трения', fmt(contact.traction) + ' Н') +
          row('Потери трения', fmt(contact.D * 1000, 4) + ' мДж') +
          row('Пик проникновения', fmt(contact.maxDepth * 1000, 5) + ' мм') +
          row('Скорость RMS', fmt(q.rms, 4) + ' м/с')
        : lead +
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
    while (running && elapsed >= dt && count++ < 96) {
      tick()
      elapsed -= dt
      steps++
    }
    if (elapsed > 0.1) elapsed = 0.1
  }
  prev = t
  if (frames % 3 === 0 || !running) display()
  view.draw(r, input('points').checked, contact, input('showContacts').checked, input('normals').checked)
  hand.draw()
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
// Opt-in, read-only snapshots for production browser regressions.
if (new URLSearchParams(location.search).has('inspect')) {
  Object.defineProperty(window, 'ropeSnapshot', {
    value: () => {
      const { rig, canvas } = view
      const { left, top, width, height } = canvas.getBoundingClientRect()
      return {
        physics: JSON.stringify({ r, contact }),
        points: Array.from({ length: r.n + 1 }, (_, i) => {
          const [x, y] = view.point(rig.camera.position.clone().fromArray(r.x, 3 * i))
          return [left + x, top + y]
        }),
        rect: { left, top, width, height },
        pose: {
          center: rig.controls.target.toArray(),
          dir: rig.dir.toArray(),
          span: rig.span,
          lens: rig.camera.type,
        },
        moving: !!rig.flight,
        goal: contact instanceof Manipulation ? contact.grip?.goal.slice() : undefined,
      }
    },
  })
}
input('speed').value = '1'
reset()
requestAnimationFrame(frame)
