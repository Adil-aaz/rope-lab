import { lessons } from './lessons/panel.ts'
import { checkpoint, Session } from './physics/session.ts'
import { openBend } from './lessons/start.ts'
import { AudioEngine } from './game/audio.ts'
import { shell } from './game/shell.ts'
import { Runner, replayInWorker } from './runner.ts'
import { nextForce, controls, type Reply } from './physics/session.ts'
import { viewer } from './view.ts'
import { type Rope, dt, type Method } from './physics/model.ts'
import { create, advance, type Scene } from './physics/scenes.ts'
import { MidpointRelease } from './physics/midpoint.ts'
import { metrics } from './physics/metrics.ts'
import { demo, load, type Trial } from './physics/experiments.ts'
import type { Contact } from './physics/contact.ts'
import { scenarios, sceneC, type SelfScene } from './physics/selfScenes.ts'
import { SelfContact } from './physics/self.ts'
import {
  bench,
  benches,
  twoHands,
  Manipulation,
  at,
  type Side,
  type XYZ,
  type Bench,
} from './physics/manipulation.ts'
import { capture } from './physics/replay.ts'
import { pointer } from './pointer.ts'
import { sample as materialFor, workshopMaterial, type Profile } from './physics/materials.ts'
import { isSample, loaded } from './physics/bundle.ts'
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
  bollard: ['Стойка', 'Две руки · цилиндр и плоскость'],
  dual: ['Две руки', 'ЛКМ — взять и вести. Отпустите кнопку, чтобы удерживать.'],
  hanging: ['Свободное свисание', 'Конец A закреплён. Нижний конец свободен.'],
  loose: ['Свободная петля', 'Один свободный виток на плоскости. Оба конца подвижны.'],
  turns: ['Три витка', 'Витки одной верёвки опираются друг на друга под собственным весом.'],
  bundle: ['Плотный пучок', 'Оба конца свободны. Для растяжения можно закрепить A и изменить тягу B.'],
  tension: ['Пучок под натяжением', 'Тяга B плавно возрастает до 1,5 Н. Конец A закреплён.'],
  relax: ['Пучок после разгрузки', 'Тяга B достигает 1,5 Н и снимается с 2 до 2,5 с. Конец A закреплён.'],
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
const params = new URLSearchParams(location.search)
let id: Mode = params.has('legacy') ? 'hands' : 'dual',
  method: Method = 'XPBD-block',
  n = 96,
  r = sceneC('loop', n).r
let contact: Contact | SelfContact | null = null
let profile: Profile = 'Flexible',
  manual: number | null = null
const hand = pointer(
  view,
  () => (contact instanceof Manipulation ? { r, c: contact } : null),
  () => r,
)
const sound = new AudioEngine()
const runner = new Runner()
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
  sound.play(on)
  if (!on) {
    runner.cancel()
    elapsed = 0
  }
  el('play').innerHTML =
    '<svg viewBox="0 0 24 24"><path d="' +
    (on ? 'M6 5h4v14H6zm8 0h4v14h-4z' : 'M6 4v16l13-8z') +
    '"/></svg>'
  el('status').textContent = on ? 'Расчёт' : 'Пауза'
  if (!on) display()
  prev = performance.now()
}
let failedStep = false
// Test harness supplies only the same grip commands as the pointer. No pose data.
type TrialCommand = { tick: number; hand: Side; u?: number; goal?: XYZ; release?: boolean }
let script: TrialCommand[] = [],
  until = Infinity
let acknowledgements: number[][] = []
let pendingMove: { when: number; hand: Side; u: number; start: XYZ; tick: number }[] = []
function reset() {
  sound.clear()
  game.reset()
  script = []
  until = Infinity
  acknowledgements = []
  pendingMove = []
  failedStep = false
  hand.release()
  const dual = twoHands(id)
  hand.mode(dual)
  document.body.classList.toggle('dual', dual)
  el('duo').hidden = !dual
  if (dual) input('floorOn').checked = true
  manual = null
  el('materialPanel').hidden = !(id === 'hands' || isSample(id))
  el('loading').hidden = !loaded(id)
  for (const b of el('profile').querySelectorAll('button')) {
    const selected = b.textContent === profile
    b.classList.toggle('on', selected)
    b.setAttribute('aria-pressed', String(selected))
    b.onclick = () => {
      profile = b.innerText as Profile
      reset()
    }
  }
  for (const key of ['anchors', 'handles']) el(key).hidden = !isBench(id)
  if (dual) el('anchors').hidden = true
  el('grabHint').hidden = !isBench(id)
  el('legend').hidden = isBench(id)
  if (isTrial(id) || isSelf(id) || isBench(id)) {
    const trial = isBench(id)
      ? bench(
          id,
          n,
          dual
            ? workshopMaterial(!school.active && game.classic)
            : id === 'tension' && profile === 'Flexible' && !game.classic
              ? workshopMaterial()
              : id === 'hands' || isSample(id)
                ? materialFor(profile)
                : undefined,
        )
      : isSelf(id)
        ? sceneC(id, n)
        : demo(id, n)
    r = trial.r
    if (id === 'dual' && school.active) openBend(r)
    contact = trial.c
    el('constants').textContent = 'EA ' + r.mat.EA + ' Н · EI ' + Math.round(r.mat.EI * 1e6) + ' мкН·м²'
    configureContact()
  } else {
    r = create(id, n, method)
    contact = null
  }
  el('materialSummary').textContent = [
    r.mat.revision === 401 ? '04B · Полиэстер' : dual ? '04A · Flexible' : 'Синтетический профиль',
    r.mat.length.toLocaleString('ru-RU') + ' м',
    (1000 * r.mat.mass).toLocaleString('ru-RU') + ' г',
  ].join(' / ')
  runner.reset(r, contact instanceof Manipulation ? contact : null)
  el('recording').hidden = !(contact instanceof Manipulation)
  el('rejectLog').hidden = !(dual && !params.has('legacy'))
  el('rejectLog').textContent = 'Отказы · 0 ↓ JSON'
  el('floorLabel').hidden = !isSample(id) && !['hands', 'thread', 'floor'].includes(id)
  el('ropeOptions').hidden = isTrial(id)
  el('surfaceOptions').hidden = isSelf(id)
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
    (r.mat.revision === 401
      ? '04B · PES'
      : dual
        ? '04A · Flexible'
        : isSample(id) || id === 'hands'
          ? '03D · ' + profile
          : isBench(id)
            ? '02D'
            : isSelf(id)
              ? '02C'
              : contact
                ? '02B'
                : id === 'sag'
                  ? '3D'
                  : id) +
    '   /   ' +
    view.backend +
    (mid ? '   /   MIDPOINT' : '')
  el('methodhint').textContent = method === 'XPBD-block' ? 'совместный' : 'локальный'
  view.home(id, r)
  if (school.active) {
    if (id !== 'dual' || n !== 96) school.clear()
    else school.reset(r)
  }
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
// Dense coils can have more than a hundred normals. Keep the overlay
// available, and remember independent choices in the two scene families.
const normals = [input('normals').checked, false, false]
const visibility = [
  { points: input('points').checked, pairs: input('showContacts').checked },
  { points: false, pairs: false },
]
function showMarkers() {
  const choice = visibility[Number(twoHands(id))]
  input('points').checked = choice.points
  input('showContacts').checked = choice.pairs
  input('normals').checked = normals[twoHands(id) ? 2 : Number(isSample(id))]
}
showMarkers()
el('scene').onchange = () => {
  normals[twoHands(id) ? 2 : Number(isSample(id))] = input('normals').checked
  visibility[Number(twoHands(id))] = {
    points: input('points').checked,
    pairs: input('showContacts').checked,
  }
  id = input('scene').value as Mode
  if (twoHands(id)) {
    n = 96
    for (const btn of el('grid').querySelectorAll('button'))
      btn.classList.toggle('on', btn.textContent === '96')
    for (const name of ['rope', 'surface']) {
      input(name + 'S').value = '0.40'
      input(name + 'K').value = '0.30'
    }
  }
  showMarkers()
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
  if (contact instanceof Manipulation) runner.send(r, contact, manual, 1)
  else tick()
  display()
}
el('reset').onclick = reset
function configureContact() {
  if (!contact) return
  const enabled = input('floorOn').checked
  el('floorText').textContent = enabled ? 'Пол вкл.' : 'Пол выкл.'
  if (contact instanceof SelfContact) {
    contact.staticMu = +input('ropeS').value
    contact.kineticMu = +input('ropeK').value
  }
  const surface =
    contact instanceof Manipulation ? contact.support : contact instanceof SelfContact ? null : contact
  if (surface) {
    surface.staticMu = +input('surfaceS').value
    surface.kineticMu = +input('surfaceK').value
    const off = surface.surface.kind === 'floor' && !enabled
    for (const name of ['surfaceS', 'surfaceK', 'surfacePreset']) input(name).disabled = off
    if (contact instanceof Manipulation) contact.floorEnabled = !off
    else surface.floorEnabled = !off
  }
}
for (const kind of ['rope', 'surface']) {
  const preset = input(kind === 'rope' ? 'friction' : 'surfacePreset'),
    s = input(kind + 'S'),
    k = input(kind + 'K')
  const update = () => {
    if (isBench(id)) configureContact()
    else reset()
  }
  preset.onchange = () => {
    const values = preset.value.split(',').map(Number)
    s.value = values[0].toFixed(2)
    k.value = values[1].toFixed(2)
    preset.value = ''
    update()
  }
  for (const field of [s, k])
    field.onchange = () => {
      field.value = Math.max(0, Number(field.value) || 0).toFixed(2)
      if (+s.value < +k.value) {
        if (field === s) k.value = s.value
        else s.value = k.value
      }
      update()
    }
}
el('floorOn').onchange = reset
input('pull').oninput = () => {
  manual = +input('pull').value
  display()
}
el('unload').onclick = () => {
  manual = 0
  display()
}
el('recording').onclick = () => {
  if (!runner.log) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(runner.log)], { type: 'application/json' }))
  a.download = 'rope-04b-input.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
el('diagnose').onclick = () => {
  if (!(contact instanceof Manipulation)) return
  const a = document.createElement('a')
  a.download = 'rope-04b-diagnostics.json'
  a.href = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify({
          recording: runner.log,
          state: capture(r, contact, id),
          metrics: metrics(r),
          work: contact.workByHand,
          rejections: contact.rejections,
          worker: runner.stats,
          depth: contact.maxDepth,
          strain: contact.peakStrain,
        }),
      ],
      { type: 'application/json' },
    ),
  )
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
for (const k of ['pinA', 'pinB'])
  el(k).addEventListener('click', () => {
    if (contact instanceof Manipulation) {
      runner.cancel()
      runner.record(r.ticks, controls(r, contact, manual, runner.serial))
    }
  })
el('rejectLog').onclick = () => {
  if (!(contact instanceof SelfContact)) return
  const state = capture(r, contact, id)
  // A rejected step already carries its applied force. At a completed
  // boundary, export the upcoming command without advancing the live state.
  if (loaded(id) && !failedStep) state.force[3 * n] = nextForce(r, id, manual)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ state, rejections: contact.rejections, steps: runner.stats })], {
      type: 'application/json',
    }),
  )
  a.download = 'rope-04b-rejections.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
for (const b of el('cameraPanel').querySelectorAll('button')) b.onclick = () => hand.camera(b.id)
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
      failedStep = false
    } catch (error) {
      failedStep = true
      play(false)
      elapsed = 0
      el('status').textContent = 'Отказ шага'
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
  if (!game.lab) return
  const q = metrics(r)
  if (loaded(id)) {
    const actual = -r.force[3 * n]
    if (manual === null) input('pull').value = String(actual)
    else input('pull').value = String(manual)
    el('newtons').textContent =
      fmt(actual, 2) +
      ' Н' +
      (manual !== null && Math.abs(manual - actual) > 0.01 ? ' → ' + fmt(manual, 2) : '')
  }
  if (contact instanceof SelfContact && contact.retries) {
    el('rejectLog').hidden = false
    el('rejectLog').textContent = 'Отказы · ' + contact.retries + ' ↓ JSON'
  }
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
      ? (twoHands(id)
          ? row(
              'Усилие L · R',
              fmt(contact.grip?.force ?? 0, 2) + ' · ' + fmt(contact.right?.force ?? 0, 2) + ' Н',
            )
          : row('Усилие захвата', fmt(contact.force) + ' Н')) +
        (document.body.classList.contains('developer')
          ? row('Подшаги · последний такт', String(contact.substeps)) +
            row('Принятые подшаги', String(runner.stats.acceptedSubsteps)) +
            row('Отказы', String(contact.retries)) +
            (contact.cylinder ? row('Стойка · контакты', String(contact.cylinder.count)) : '')
          : '') +
        row('Опора · покой / скольж.', contact.support.stuck + ' / ' + contact.support.sliding) +
        row('Самоконтакт · пары', String(contact.count)) +
        (isSample(id)
          ? row('Прижим · трение', fmt(contact.load, 2) + ' · ' + fmt(contact.traction, 2) + ' Н') +
            row('Покой · скольжение', contact.stuck + ' / ' + contact.sliding)
          : '') +
        row('Пик деформации', fmt(100 * contact.peakStrain, 2) + ' %') +
        row('Пик проникновения', fmt(contact.maxDepth * 1000, 4) + ' мм') +
        row(
          'Потери трения',
          fmt(1000 * (contact.slideLoss + contact.support.D + (contact.cylinder?.D ?? 0))) + ' мДж',
        ) +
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
          row(
            'Потери трения',
            fmt((contact instanceof SelfContact ? contact.slideLoss : contact.D) * 1000, 4) + ' мДж',
          ) +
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
function pump() {
  if (!running || !(contact instanceof Manipulation) || runner.pending) return
  if (r.ticks >= until) return
  while (script[0]?.tick === r.ticks) {
    const cmd = script.shift()!
    const when = performance.now()
    if (cmd.release) contact.release(cmd.hand)
    if (cmd.u !== undefined && !contact.grab(r, cmd.u, cmd.hand)) throw Error('Rejected test input')
    if (cmd.goal) {
      if (!contact.getGrip(cmd.hand)) throw Error('No such test grip')
      contact.move(cmd.goal, cmd.hand)
    }
    const u = contact.getGrip(cmd.hand)?.u ?? -1
    pendingMove.push({ when, hand: cmd.hand, u, start: u < 0 ? [0, 0, 0] : at(r, u), tick: r.ticks })
  }
  const count = Math.min(
    96,
    until - r.ticks,
    (script[0]?.tick ?? Infinity) - r.ticks,
    Math.floor(elapsed / dt),
  )
  runner.sound = sound.enabled
  if (count > 0) runner.send(r, contact, manual, count)
}
runner.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
  if (!(contact instanceof Manipulation)) return
  if (
    runner.pending?.seq === data.seq &&
    (runner.pending.grip !== contact.grip || runner.pending.right !== contact.right)
  ) {
    runner.cancel()
    pump()
    return
  }
  if (!runner.commit(r, contact, data)) return
  if (!data.error && runner.log && school.active) school.observe(r, runner.log)
  sound.receive(data.audio)
  if (pendingMove.length) {
    const now = performance.now()
    pendingMove = pendingMove.filter((m) => {
      const row = acknowledgements.find(
        (a) => a[0] === m.when && a[1] === m.tick && a[2] === Number(m.hand === 'Right'),
      ) ?? [m.when, m.tick, Number(m.hand === 'Right'), now - m.when, -1]
      if (row.length === 5) {
        row.push(m.u)
        acknowledgements.push(row)
      }
      if (m.u < 0) return false
      if (at(r, m.u).some((x, i) => x !== m.start[i])) {
        row[4] = now - m.when
        return false
      }
      return r.ticks - m.tick < 192
    })
  }
  const done = r.ticks - data.start
  steps += done
  elapsed = Math.max(0, elapsed - done * dt)
  trace.push(...data.samples)
  if (trace.length > 481) trace.splice(0, trace.length - 481)
  failedStep = !!data.error
  if (failedStep) {
    play(false)
    el('status').textContent = 'Отказ шага'
    el('note').textContent = 'Шаг остановлен: ' + data.error
    if (game.playing) game.fail('Расчёт остановлен · подробности в F8')
  } else if (game.playing && outsideDesk(r)) game.fail('Верёвка вышла за рабочую зону')
  else if (!running) display()
  else pump()
}
function outsideDesk(rope: Rope) {
  for (let i = 0; i < rope.x.length; i += 3)
    if (Math.abs(rope.x[i]) > 1.38 || Math.abs(rope.x[i + 2]) > 0.765 || rope.x[i + 1] > 1.5) return true
  return false
}
runner.worker.onerror = (e) => {
  if (game.playing) game.fail('Ошибка расчёта')
  play(false)
  el('status').textContent = 'Ошибка Worker'
  el('note').textContent = e.message
}
function frame(t: number) {
  if (game.onTitle) {
    prev = t
    requestAnimationFrame(frame)
    return
  }
  if (running) {
    elapsed += Math.min(0.08, Math.max(0, (t - prev) / 1000)) * Number(input('speed').value)
    if (contact instanceof Manipulation) pump()
    else {
      let count = 0
      while (running && elapsed >= dt && count++ < 96) {
        tick()
        elapsed -= dt
        steps++
      }
    }
    if (elapsed > 0.1) elapsed = 0.1
    if (runner.inspect) runner.maxDebt = Math.max(elapsed, runner.maxDebt)
  }
  prev = t
  const drawStart = runner.inspect ? performance.now() : 0
  if (game.lab && (frames % 3 === 0 || !running)) display()
  hand.navigate()
  view.draw(r, input('points').checked, contact, input('showContacts').checked, input('normals').checked)
  hand.draw()
  sound.update(view.rig.camera)
  if (game.lab && !params.has('legacy') && !(frames % 6)) {
    el('audioDebug').hidden = false
    el('audioDebug').textContent =
      sound.debug() + (school.active ? '\n04D · ' + JSON.stringify(school.stats(), null, 1) : '')
  }
  if (game.playing && contact instanceof Manipulation) game.hud(r, contact)
  if (school.active) school.frame(r, t)
  if (runner.inspect) runner.drawMs += performance.now() - drawStart
  frames++
  if (t - then > 600) {
    if (game.lab)
      el('perf').textContent =
        Math.round((frames * 1000) / (t - then)) +
        ' FPS  /  ' +
        fmt((steps * dt * 1000) / (t - then), 2) +
        '× факт.' +
        (contact instanceof Manipulation ? ' · Worker ' + Math.round(runner.stats.roundtrip) + ' мс' : '')
    frames = steps = 0
    then = t
  }
  requestAnimationFrame(frame)
}
// Diagnostics are opt-in. The separate test flag also enables scheduled inputs.
if (new URLSearchParams(location.search).has('inspect')) {
  Object.defineProperty(window, 'ropeAudio', { value: () => sound.snapshot() })
  if (params.has('test')) {
    Object.defineProperty(window, 'ropeBytes', {
      value: () => [...new Uint8Array(r.x.buffer), ...new Uint8Array(r.v.buffer)],
    })
    Object.defineProperty(window, 'ropeAudioTap', { value: () => sound.analyser })
    Object.defineProperty(window, 'ropeQueue', {
      value: (commands: TrialCommand[], end: number) => {
        reset()
        school.scheduled(params.has('profileGhost'))
        script = structuredClone(commands)
        until = end
        prev = performance.now()
      },
    })
    Object.defineProperty(window, 'ropeAck', { value: () => structuredClone(acknowledgements) })
  }
  Object.defineProperty(window, 'ropeLog', { value: () => structuredClone(runner.log) })
  Object.defineProperty(window, 'ropeReplay', { value: replayInWorker })
  Object.defineProperty(window, 'ropePackets', { value: () => runner.packets.map((a) => a.slice()) })
  Object.defineProperty(window, 'ropeTiming', {
    value: () => ({
      mission: school.stats(),
      calls: view.calls,
      ticks: r.ticks,
      stage: game.stage,
      events: runner.log?.events.length,
      side: hand.chosen,
      dragging: hand.moving,
      endPoint: [r.x[3 * r.n], r.x[3 * r.n + 1], r.x[3 * r.n + 2]],
      drawMs: runner.drawMs,
      maxDebt: runner.maxDebt,
      pending: !!runner.pending,
      moving: !!view.rig.flight,
      ...runner.stats,
    }),
  })
  Object.defineProperty(window, 'ropeSnapshot', {
    value: () => {
      const { rig, canvas } = view
      const { left, top, width, height } = canvas.getBoundingClientRect()
      return {
        physics: JSON.stringify({ r, contact }),
        worker: runner.stats,
        commands: runner.log?.events.length,
        pending: !!runner.pending,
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
const game = shell(
  {
    sound,
    hand,
    view,
    play,
    reset,
    running: () => running,
    state: () => ({ r, c: contact instanceof Manipulation ? contact : null }),
    select(mode) {
      input('scene').value = mode
      input('scene').dispatchEvent(new Event('change'))
    },
  },
  params.has('legacy'),
)
function saveFrame() {
    if (!(contact instanceof Manipulation)) throw Error('Missing grip state')
    const saved = checkpoint(r, contact, runner.serial),
      log = structuredClone(runner.log),
      chosen = hand.chosen
    const rig = view.rig,
      pose = rig.pose,
      lens = rig.camera === rig.perspective
    // During worker computation a newer pointer goal can be pending.
    // Only store the last accepted input with this checkpoint.
    const inp = log?.events.at(-1)?.input,
      hands = saved.state.bench?.dual?.hands
    if (inp && hands) {
      if (hands[0] && inp.grip) hands[0].goal = [...inp.grip.goal]
      if (hands[1] && inp.dual?.right) hands[1].goal = [...inp.dual.right.goal]
      if (saved.state.bench?.grip && inp.grip) saved.state.bench.grip.goal = [...inp.grip.goal]
    }
    return () => {
      hand.stop()
      play(false)
      sound.clear()
      const restored = new Session(structuredClone(saved))
      r = restored.r
      contact = restored.c
      runner.reset(r, restored.c)
      runner.serial = saved.serial
      runner.lastGrip = restored.c.grip
      runner.log = structuredClone(log)
      runner.lastInput = inp ? JSON.stringify(inp) : ''
      rig.cancel()
      rig.switchLens(lens)
      rig.apply(pose)
      hand.choose(chosen)
      trace.length = 0
      failedStep = false
      game.reset()
      game.pause(false)
    }
  }
const school = lessons({
  view, hand, game, pause: game.pause, run: () => running, save: saveFrame,
})
hand.install({
  pause: game.pause,
  hints: () => input('hints').checked,
  save() {
    const restore = saveFrame(), rewind = school.saveGesture()
    return () => {
      restore()
      rewind()
    }
  },
})
input('speed').value = '1'
input('scene').value = id
if (game.lab) reset()
else if (params.has('inspect') && params.has('workshop')) game.start('dual')
else game.menu()
requestAnimationFrame(frame)
