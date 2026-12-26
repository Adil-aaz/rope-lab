/// <reference types="vite/client" />
import cover from './cover.png?inline'
import { Vector3 } from 'three'
import { at, dist, type Manipulation, type XYZ, twoHands } from '../physics/manipulation.ts'
import type { Rope } from '../physics/model.ts'
import type { pointer } from '../pointer.ts'
import type { viewer } from '../view.ts'
import './shell.css'

const $ = (id: string) => document.getElementById(id)!
const field = (id: string) => $(id) as HTMLInputElement
const icons = {
  arrow: 'M3 12h17m-7-7 7 7-7 7',
  learn: 'M12 6C10 4 5 4 2 5v14c3-1 8-1 10 1 2-2 7-2 10-1V5c-3-1-8-1-10 1v14',
  resume: 'M5 6a9 9 0 1 1-1.8 9M5 2v5h5m1 1 6 4-6 4z',
  lock: 'M6 10h12v10H6z M8 10V7a4 4 0 1 1 8 0v3m-4 4v2',
  tasks: 'M9 5H5v16h14V5h-4M9 3h6v4H9zM8 12l2 2 5-4m-7 7h7',
  knot: 'M2 5c7-5 14 20 19 11 4-8-4-11-9-5-4 5-7 10-10 5-3-5 1-9 6-6m6 5 7 6',
  settings: 'M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11M8 4h4v4H8zM13 10h4v4h-4zM6 16h4v4H6z',
  pause: 'M8 5v14m8-14v14',
  play: 'M6 4v16l13-8z',
  reset: 'M4 8a9 9 0 1 1-.5 7M4 3v6h6',
  exit: 'M4 10l8-7 8 7v10h-6v-7h-4v7H4z',
  help: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M6 9h.3m3.7 0h.3m3.7 0h.3m3.7 0h.3M6 12h.3m3.7 0h.3m3.7 0h.3m3.7 0h.3M8 15h8',
  close: 'M6 6l12 12M6 18 18 6',
  full: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  bench: 'M2 8h20v4H2zM5 12v8h2v-8m10 0v8h2v-8M7 16h10',
  peg: 'M7 6a5 2 0 1 0 10 0 5 2 0 1 0-10 0v12c0 3 10 3 10 0V6M3 14c-3-4 17-5 18-2 1 2-1 3-4 3',
}
const icon = (k: keyof typeof icons) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
  icons[k] +
  '"/></svg>'
const action = (id: string, k: keyof typeof icons, text: string) =>
  '<button id="' + id + '" aria-label="' + text + '" title="' + text + '">' + icon(k) + '</button>'
const key = 'rope.workshop.04a'
const defaults = {
  classic: false,
  master: 0.84,
  rope: 0.85,
  enabled: true,
  quality: 1,
  shadows: 1,
  sensitivity: 1,
  depth: 1,
  hints: true,
  done: false,
}
function load() {
  const s = { ...defaults }
  try {
    const x = JSON.parse(localStorage.getItem(key) ?? '{}')
    for (const k of ['quality', 'shadows'] as const) if ([0, 1, 2].includes(x[k])) s[k] = x[k]
    for (const k of ['sensitivity', 'depth'] as const)
      if (Number.isFinite(x[k]) && x[k] >= 0.3 && x[k] <= 2) s[k] = x[k]
    for (const k of ['hints', 'done', 'enabled', 'classic'] as const)
      if (typeof x[k] === 'boolean') s[k] = x[k]
    for (const k of ['master', 'rope'] as const)
      if (Number.isFinite(x[k]) && x[k] >= 0 && x[k] <= 1) s[k] = x[k]
  } catch {}
  return s
}
type Host = {
  sound: import('./audio.ts').AudioEngine
  hand: ReturnType<typeof pointer>
  view: ReturnType<typeof viewer>
  play: (run: boolean) => void
  running: () => boolean
  state: () => { r: Rope; c: Manipulation | null }
  select: (mode: string) => void
  reset: () => void
}
export function shell(host: Host, legacy: boolean) {
  const { view, hand } = host
  const s = load()
  if (!legacy) host.sound.configure(s)
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(s))
    } catch {
      $('persist').hidden = false
    }
  }
  const root = document.createElement('div')
  root.id = 'ropeGame'
  root.innerHTML = `
 <div id="titlePage">
 <div class="titleInner">
 <div class="masthead">
 <svg viewBox="0 0 164 40" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
 <path d="M0 20h50m64 0h50M47 17l4 3-4 3m70-6-4 3 4 3"/>
 <g stroke-width="2"><path d="M54 24C70 7 83 41 99 24C117 4 79 3 72 27C69 40 87 39 91 27M110 16C94 33 81-1 65 16C47 36 85 37 92 13C95 0 77 1 73 13"/></g></svg>
 <h1>ROPE</h1><div>THE ART OF TYING</div></div>
 <nav aria-label="Главное меню">
 <button id="enter">${icon('bench')}<span>Свободная мастерская</span>${icon('arrow')}</button>
 <button id="continue" disabled>${icon('resume')}<span>Продолжить</span><small>Нет сессии</small></button>
 <button id="train">${icon('learn')}<span>Научиться вязать</span><small>2 узла</small></button>
 <button id="tasks">${icon('tasks')}<span>Практика</span></button>
 <button id="knots">${icon('knot')}<span>Самопроверка</span></button>
 <button id="prefs">${icon('settings')}<span>Настройки</span></button>
 </nav>
 </div>
 <div class="edition">R01-FIX <i></i> МАСТЕРСКАЯ</div>
 </div>
 <div id="hud">
 <div class="topLeft surface"><button id="flat">${icon('bench')}Стол</button><button id="withPost">${icon('peg')}Стойка</button></div>
 <div class="topRight surface">${action('guide', 'help', 'Управление')}${action('options', 'settings', 'Настройки')}${action('restart', 'reset', 'Сбросить сцену')}${action('freeze', 'pause', 'Пауза')}${action('back', 'exit', 'Главное меню')}</div>
 <div id="targetCue"></div><div id="hintLine"><span></span><button id="skip">Пропустить</button></div>
 <div id="handsHud" class="surface">${['Left', 'Right'].map((h, i) => '<button class="' + h + '" id="hud' + h + '"><kbd>' + (i ? 'E' : 'Q') + '</kbd><span>' + (i ? 'Правая' : 'Левая') + '<small></small></span></button>').join('')}</div>
 <div id="depthTag"></div>
 <div id="stopped"><span></span><button id="unpause">Продолжить</button></div>
 </div>
 <div id="shade" hidden>
 <div role="dialog" aria-modal="true" aria-labelledby="dialogTitle" id="dialog">
 ${action('dismiss', 'close', 'Закрыть')}<div class="rubric">ROPE　/　THE ART OF TYING</div><h2 id="dialogTitle"></h2>
 <div id="preferences">
 <label>Графика<select id="quality"><option>Low</option><option>Medium</option><option>High</option></select></label>
 <label>Тени<select id="shadows"><option>Низкие</option><option>Средние</option><option>Высокие</option></select></label>
 <label>Скорость камеры<input id="sensitivity" type="range" min="0.3" max="2" step="0.1"><output></output></label>
 <label>Чувствительность глубины<input id="depth" type="range" min="0.3" max="2" step="0.1"><output></output></label>
 <label>Подсказки<input type="checkbox" id="hints"></label>
 <label>Звук<input type="checkbox" id="enabled"></label>
 <label>Общая громкость<input id="master" type="range" min="0" max="1" step=".01"><output></output></label>
 <label>Верёвка<input id="rope" type="range" min="0" max="1" step=".01"><output></output></label>
 <div id="compare"><span></span><button id="switchMaterial"></button></div>
 <small class="credit">Rope pull 2.wav · Huggy13ear · Freesound #138958 · CC BY 4.0 · фрагменты</small>
 <button id="screen">${icon('full')}<span></span></button><small id="persist" hidden>Локальное сохранение недоступно</small>
 </div>
 <div id="reference">${[
   ['Q / E / Tab', 'Выбор руки'],
   ['ЛКМ', 'Взять и вести'],
   ['Отпустить ЛКМ', 'Удерживать'],
   ['R / Esc', 'Отпустить одну / обе'],
   ['ЛКМ + колесо', 'Глубина · Shift точнее'],
   ['ПКМ / колесо', 'Вращение / масштаб'],
   ['Alt + ЛКМ', 'Приблизиться к точке'],
   ['1 / 2 / 3 / 4', 'Обзор / верх / фронт / бок'],
   ['F / O / Home', 'Фокус / проекция / домой'],
   ['Space + WASD', 'Сдвиг камеры'],
   ['F8', 'Режим разработчика'],
 ]
   .map(([k, t]) => '<div><kbd>' + k + '</kbd>' + t + '</div>')
   .join('')}</div>
 <button id="done">Готово</button>
 </div></div>`
  document.body.append(root)
  $('titlePage').style.backgroundImage = 'url("' + cover + '")'
  let screen: 'menu' | 'work' | 'lab' = legacy ? 'lab' : 'menu',
    modal = false,
    autoResume = false,
    available = false
  let phase = 0,
    origin: XYZ = [0, 0, 0],
    focus = new Vector3(),
    lastRun: boolean | undefined,
    lastHint = '',
    msg = '',
    boundary = false
  const pause = (b: boolean) => {
    host.play(!b)
    if (screen === 'work') hand.configure(true, modal || boundary || b, s.depth)
  }
  function configure() {
    const active = screen === 'work'
    document.body.classList.toggle('menu', screen === 'menu')
    document.body.classList.toggle('game', screen !== 'lab')
    root.hidden = screen === 'lab'
    $('titlePage').hidden = screen !== 'menu'
    $('hud').hidden = !active
    $('hud').inert = $('titlePage').inert = modal
    $('shade').hidden = !modal
    hand.configure(active, screen === 'menu' || modal || (active && (boundary || !host.running())), s.depth)
    view.configure(active, s.quality, s.shadows, s.sensitivity)
    if (screen === 'menu' && view.backend !== 'WebGL 2') {
      $('enter').textContent = 'Для мастерской нужен WebGL 2'
      for (const id of ['enter', 'tasks', 'knots', 'train', 'continue'])
        ($(id) as HTMLButtonElement).disabled = true
    }
    if (!legacy && screen === 'lab') document.body.classList.add('developer')
    else document.body.classList.remove('developer')
  }
  const saved = () => {
    s.done = true
    save()
    phase = 0
  }
  function start(mode: string, tour = false) {
    screen = 'work'
    available = true
    configure()
    host.select(mode)
    lastRun = undefined
    phase = document.body.classList.contains('tying') ? 0 : tour || (!s.done && s.hints) ? 1 : 0
    if (tour) {
      s.hints = true
      field('hints').checked = true
      save()
    }
  }
  function menu() {
    pause(true)
    screen = 'menu'
    const btn = $('continue') as HTMLButtonElement
    btn.disabled = !available
    btn.querySelector('small')!.textContent = available ? 'В этой сессии' : 'Нет сессии'
    configure()
  }
  function dev() {
    if (modal) return
    hand.stop()
    const restore = host.state().c?.mode
    if (screen === 'lab') {
      if (!restore || !twoHands(restore) || !available) {
        start('dual')
        return
      }
      screen = 'work'
      configure()
      view.home(restore, host.state().r)
      return
    }
    if (screen === 'menu' && !available) start('dual')
    screen = 'lab'
    configure()
    view.home(host.state().c!.mode, host.state().r)
  }
  $('enter').onclick = () => start('dual')
  $('train').onclick = () => start('dual', true)
  $('continue').onclick = () => {
    screen = 'work'
    configure()
    if (!msg) pause(false)
    lastRun = undefined
  }
  $('back').onclick = menu
  $('flat').onclick = () => {
    if (host.state().c?.mode !== 'dual') start('dual')
  }
  $('withPost').onclick = () => {
    if (host.state().c?.mode !== 'bollard') start('bollard')
  }
  $('skip').onclick = saved
  $('freeze').onclick = () => {
    if (!msg) pause(host.running())
  }
  $('restart').onclick = host.reset
  $('unpause').onclick = () => {
    if (msg) host.reset()
    else pause(false)
  }
  for (const side of ['Left', 'Right'] as const) $('hud' + side).onclick = () => hand.choose(side)
  function open(help: boolean) {
    modal = true
    autoResume = host.running()
    pause(true)
    $('preferences').hidden = help
    $('reference').hidden = !help
    $('dialogTitle').textContent = help ? 'Управление' : 'Настройки'
    configure()
    $('dismiss').focus()
  }
  function close() {
    modal = false
    configure()
    if (autoResume && screen === 'work' && !document.hidden) pause(false)
    lastRun = undefined
  }
  $('guide').onclick = () => open(true)
  $('prefs').onclick = $('options').onclick = () => open(false)
  $('dismiss').onclick = $('done').onclick = close
  $('shade').onclick = (e) => {
    if (e.target === $('shade')) close()
  }
  for (const name of ['quality', 'shadows'] as const) {
    const sel = $(name) as HTMLSelectElement
    sel.selectedIndex = s[name]
    sel.onchange = () => {
      s[name] = sel.selectedIndex
      save()
    }
  }
  for (const name of ['sensitivity', 'depth'] as const) {
    const f = field(name)
    f.value = String(s[name])
    const show = () => {
      f.nextElementSibling!.textContent = s[name].toFixed(1) + '×'
    }
    f.oninput = () => {
      s[name] = Number(f.value)
      show()
      save()
    }
    show()
  }
  field('hints').checked = s.hints
  field('hints').onchange = () => {
    s.hints = field('hints').checked
    save()
  }
  const reflect = () => {
    $('compare').querySelector('span')!.textContent = s.classic ? '04A · Исходная' : '04B · Полиэстер'
    $('switchMaterial').textContent = 'Сбросить и включить ' + (s.classic ? '04B' : '04A')
  }
  reflect()
  $('switchMaterial').onclick = () => {
    s.classic = !s.classic
    save()
    reflect()
    if (screen === 'work') {
      host.reset()
      pause(true)
      configure()
    } else {
      available = false
      menu()
    }
  }
  field('enabled').checked = s.enabled
  field('enabled').onchange = () => {
    s.enabled = field('enabled').checked
    host.sound.configure(s)
    save()
  }
  for (const k of ['master', 'rope'] as const) {
    const el = field(k)
    const show = () => {
      el.nextElementSibling!.textContent = Math.round(s[k] * 100) + '%'
    }
    el.value = String(s[k])
    show()
    el.oninput = () => {
      s[k] = Number(el.value)
      show()
      host.sound.configure(s)
      save()
    }
  }
  const full = () => {
    $('screen').querySelector('span')!.textContent = document.fullscreenElement
      ? 'Выйти из полного экрана'
      : 'На весь экран'
  }
  full()
  document.addEventListener('fullscreenchange', full)
  $('screen').hidden = !document.fullscreenEnabled
  $('screen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      $('screen').hidden = true
    }
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (modal && e.code === 'Escape') {
        e.preventDefault()
        close()
      } else if (e.code === 'F8' && !e.repeat) {
        e.preventDefault()
        dev()
      }
    },
    true,
  )
  const tip = $('hintLine').querySelector('span')!
  let oldDir = new Vector3(),
    turns = 0
  function hud(r: Rope, c: Manipulation) {
    const run = host.running()
    if (lastRun !== run) {
      hand.configure(true, modal || boundary || !run, s.depth)
      lastRun = run
      $('freeze').innerHTML = icon(run ? 'pause' : 'play')
      $('freeze').title = run ? 'Пауза' : 'Продолжить'
      $('freeze').setAttribute('aria-label', $('freeze').title)
      $('stopped').hidden = run
      $('stopped').querySelector('span')!.textContent = msg || 'Пауза'
      $('unpause').textContent = msg ? 'Сбросить' : 'Продолжить'
    }
    if (hand.spatial) {
      $('flat').setAttribute('aria-pressed', String(c.mode === 'dual'))
      $('withPost').setAttribute('aria-pressed', String(c.mode === 'bollard'))
      return
    }
    const left = c.grip,
      right = c.right
    for (const side of ['Left', 'Right'] as const) {
      const btn = $('hud' + side),
        g = c.getGrip(side)
      const status = g ? 'Удерживает' : hand.chosen === side && hand.hover >= 0 ? 'Взять' : 'Свободна'
      if (btn.querySelector('small')!.textContent !== status)
        btn.querySelector('small')!.textContent = status
      btn.setAttribute('aria-pressed', String(hand.chosen === side))
    }
    $('flat').setAttribute('aria-pressed', String(c.mode === 'dual'))
    $('withPost').setAttribute('aria-pressed', String(c.mode === 'bollard'))
    const cue = $('targetCue')
    let hint = ''
    if (s.hints && phase > 0 && run) {
      if (phase < 4 && left && phase === 1) {
        origin = at(r, left.u)
        phase = 2
      }
      if (phase >= 2 && phase <= 4 && !left) phase = 1
      if (phase === 2 && left && dist(origin, left.goal) > 0.018) phase = 3
      if (phase === 3 && !hand.moving) phase = 4
      if (phase === 4 && hand.chosen === 'Right') {
        phase = 5
        turns = hand.wheelTurns
      }
      if (phase === 5 && right) phase = 6
      if (phase === 6 && !right) phase = 5
      if (phase === 6 && hand.chosen === 'Right' && hand.wheelTurns !== turns) {
        phase = 7
        oldDir = view.rig.dir
      }
      if (phase === 7 && oldDir.distanceTo(view.rig.dir) > 0.06) phase = 8
      const tips = [
        '',
        'ЛКМ  ·  Возьмите верёвку левой рукой',
        'Потяните участок мышью',
        'Отпустите ЛКМ, чтобы сохранить захват',
        'E  ·  Выберите правую руку',
        'ЛКМ  ·  Возьмите второй участок',
        'Ведите правой рукой и прокрутите колесо',
        oldDir.y > 0.98 ? '1  ·  Смените ракурс' : '2  ·  Посмотрите на стол сверху',
        'Готово. Теперь попробуйте сделать петлю',
      ]
      hint =
        phase === 1 && hand.chosen !== 'Left'
          ? 'Q  ·  Выберите левую руку'
          : (phase === 5 && hand.chosen !== 'Right') || (phase === 6 && hand.chosen !== 'Right')
            ? 'E  ·  Выберите правую руку'
            : tips[phase]
      $('skip').textContent = phase === 8 ? 'Готово' : 'Пропустить'
    } else if (run && s.hints) {
      hint = hand.moving
        ? 'Колесо  ·  Глубина     Shift  ·  Точнее'
        : c.getGrip(hand.chosen)
          ? 'ЛКМ  ·  Вести     R  ·  Отпустить'
          : 'ЛКМ  ·  Взять верёвку'
    }
    cue.hidden = !run || !s.hints || !(phase === 1 || phase === 5)
    if (!cue.hidden) {
      const [x, y] = view.point(focus.fromArray(at(r, phase === 1 ? 20 : left && left.u > 60 ? 24 : 76)))
      cue.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    }
    if ($('lift').textContent?.startsWith('Точка')) hint = $('lift').textContent!
    if (hint !== lastHint) {
      tip.textContent = lastHint = hint
    }
    $('hintLine').hidden = !hint || !run
    $('skip').hidden = !phase
    $('depthTag').hidden = !hand.moving
    if (hand.moving) $('depthTag').textContent = $('lift').textContent
  }
  configure()
  return {
    get classic() {
      return legacy || s.classic
    },
    get playing() {
      return screen === 'work'
    },
    get lab() {
      return screen === 'lab'
    },
    get onTitle() {
      return screen === 'menu'
    },
    get stage() {
      return phase
    },
    get blocked() {
      return modal || boundary
    },
    start,
    pause,
    menu,
    hud,
    dev,
    reset() {
      if (screen === 'work') hand.configure(true, false, s.depth)
      boundary = false
      msg = ''
      lastRun = undefined
      if (phase) phase = 1
    },
    fail(message: string) {
      lastRun = undefined
      msg = message
      boundary = true
      hand.configure(true, true, s.depth)
      pause(true)
    },
  }
}
