import { Vector3 } from 'three'
import { knots, copy, type Knot, type Mode } from './catalog.ts'
import { Mission } from './engine.ts'
import { Progress } from './progress.ts'
import { Guide, Playback, type Show } from './guide.ts'
import type { viewer } from '../view.ts'
import type { pointer } from '../pointer.ts'
import type { shell } from '../game/shell.ts'
import type { Rope } from '../physics/model.ts'
import type { Recording } from '../physics/session.ts'
import './panel.css'
const el = (s: string) => document.getElementById(s)!
const txt = (id: string, v: string) => {
  if (el(id).textContent !== v) el(id).textContent = v
}
const ids: Knot[] = ['K01', 'K02']
// Parametric illustrations, used only for the two catalogue thumbnails.
function portrait(k: Knot) {
  const pts = Array.from({ length: 161 }, (_, i) => {
    const t = (i * Math.PI) / 80,
      s = Math.sin,
      c = Math.cos
    return k === 'K01'
      ? [100 + 24 * (s(t) + 2 * s(2 * t)), 72 + 20 * (c(t) - 2 * c(2 * t)), -s(3 * t)]
      : [100 + 26 * (2 + c(2 * t)) * c(3 * t), 70 + 18 * (2 + c(2 * t)) * s(3 * t), s(4 * t)]
  })
  const paths = pts
    .slice(0, -1)
    .map(([x, y, z], i) => ({
      z,
      path:
        'M' +
        x.toFixed(2) +
        ' ' +
        y.toFixed(2) +
        'L' +
        pts[i + 1][0].toFixed(2) +
        ' ' +
        pts[i + 1][1].toFixed(2),
    }))
    .sort((a, b) => a.z - b.z)
  return (
    '<svg viewBox="0 0 200 140" aria-hidden="true" fill="none" stroke-linecap="round">' +
    Array.from({ length: 8 }, (_, j) => {
      const d = paths
        .filter((p) => Math.min(7, Math.floor((1 + p.z) * 4)) === j)
        .map((p) => p.path)
        .join('')
      return ['#291c13', '#ba824a', '#f2d5a1', '#fff0c5']
        .map(
          (color, i) =>
            '<path d="' + d + '" stroke="' + color + '" stroke-width="' + [17, 12, 9, 3][i] + '"/>',
        )
        .join('')
    }).join('') +
    '</svg>'
  )
}
type Host = {
  view: ReturnType<typeof viewer>
  hand: ReturnType<typeof pointer>
  game: ReturnType<typeof shell>
  pause: (on: boolean) => void
  save: () => () => void
  run: () => boolean
}
export function lessons(host: Host) {
  const { game, view, hand } = host,
    progress = new Progress()
  const catalog = document.createElement('div')
  catalog.id = 'catalog'
  catalog.hidden = true
  el('ropeGame').append(catalog)
  catalog.innerHTML = `<section><div class="bookhead"><small>ROPE　 /　 ШКОЛА УЗЛОВ</small><button id="closebook">← Главное меню</button></div>
 <h2>Выбери узел</h2><div class="tabs"><button id="learn">Обучение</button><button id="practice">Практика</button><button id="challenge">Самопроверка</button></div><p id="modeIntro"></p>
 <div class="cards">${ids.map((k, i) => `<button id="${k}"><small>0${i + 1}　·　${knots[k].difficulty}</small>${portrait(k)}<strong>${knots[k].name}</strong><small>${knots[k].en}</small><span>${knots[k].intro}</span><b id="rank${k}"></b></button>`).join('')}</div>
 <div class="bookhead"><span>Два захвата · высота колесом</span><button id="basics">Как управлять →</button></div><small id="offlineWarn"></small></section>`
  el('hud').insertAdjacentHTML(
    'afterbegin',
    `<div id="lesson" hidden>
 <canvas id="guidance"></canvas>
 <button class="surface" id="lessonTitle"><small id="lessonMode"></small><strong id="knotTitle"></strong></button>
 <div id="stepBar" class="surface"><small id="stageText"></small><i><b></b></i></div>
 <div id="toolsK" class="surface">
 <button id="levels">✧　Подсказки</button><button id="watch">▷　Показать шаг</button><button id="fullDemo">▷　Весь узел</button>
 <button id="sample">◎　Образец</button><hr>
 <button id="undo">↶　Повторить шаг</button><button id="prior">←　Шаг назад</button>
 <button id="free">⌂　Мастерская</button></div>
 <div id="levelsK" class="surface" hidden><small>Уровень помощи</small>
 ${['Без помощи', 'Подсветка участка', 'Путь и высота', 'Показ шага', 'Весь узел'].map((a, i) => `<button id="help${i}">${i} · ${a}</button>`).join('')}</div>
 <div id="taskK" class="surface" aria-live="polite"><b id="instruct"></b><span id="tipK"></span></div>
 <div id="demoTools" class="surface" hidden><button id="togglePlay">Пауза</button><button id="loopPlay">Повтор</button><button id="slow">½×</button><button id="endPlay">Вернуться к попытке</button></div>
 <div id="successK" class="surface" hidden><strong id="congrats"></strong><span id="earned"></span><div><button id="solo">Без подсказок</button><button id="nextK"></button></div></div>
 </div>`,
  )
  const guide = new Guide(view, el('guidance') as HTMLCanvasElement)
  const portraits = Object.fromEntries(ids.map((k) => [k, portrait(k)]))
  let mode: Mode = 'learn',
    m: Mission | null = null,
    demo: Playback | null = null
  let before: (() => void) | null = null,
    guideMs = 0,
    frames = 0,
    lastStep = -1,
    rendered = false
  const saves: { restore: () => void; level: number; tick: number }[] = []
  function choose(v: Mode) {
    mode = v
    for (const id of ['learn', 'practice', 'challenge'])
      el(id).setAttribute('aria-pressed', String(id === v))
    txt(
      'modeIntro',
      {
        learn: 'Следуй за подсветкой. Можно посмотреть движение и повторить шаг.',
        practice: 'Свяжи узел своим способом. Подсказки доступны по запросу.',
        challenge: 'Повтори форму без помощи и отпусти обе руки. Время не ограничено.',
      }[mode],
    )
    for (const k of ids) txt('rank' + k, copy.ranks[progress.rank(k)] + '　→')
    txt('offlineWarn', progress.persistent ? '' : 'Прогресс хранится до закрытия игры')
  }
  function book(v: Mode) {
    choose(v)
    catalog.hidden = false
    el('titlePage').inert = true
  }
  function close() {
    catalog.hidden = true
    el('titlePage').inert = false
  }
  function end() {
    if (!demo) return
    demo = null
    before?.()
    before = null
    host.pause(false)
    el('lesson').classList.remove('showing')
    el('demoTools').hidden = true
  }
  function clear() {
    end()
    close()
    m = null
    saves.length = 0
    el('lesson').hidden = true
    document.body.classList.remove('tying')
  }
  function start(k: Knot, v: Mode) {
    clear()
    mode = v
    m = new Mission(k, v, progress)
    game.start('dual')
  }
  function show(v: Show) {
    if (!m || !host.run() || game.blocked || demo) return
    hand.stop()
    m.assisted = true
    const pose = view.rig.pose,
      was = view.rig.camera === view.rig.perspective
    before = () => {
      view.rig.cancel()
      view.rig.switchLens(was)
      view.rig.apply(pose)
    }
    host.pause(true)
    demo = new Playback(m, v)
    el('demoTools').hidden = false
    el('levelsK').hidden = true
    el('lesson').classList.add('showing')
    for (const id of ['togglePlay', 'loopPlay', 'slow']) el(id).hidden = v === 'result'
    txt('slow', '½×')
  }
  function restore(d: number) {
    if (!m || demo) return
    const i = Math.max(0, m.index - d),
      q = saves[i]
    if (!q) return
    hand.clearHistory()
    q.restore()
    m.rewind(i, q.level, q.tick)
    saves.length = i + 1
    el('levelsK').hidden = true
    rendered = true
  }
  el('train').onclick = () => book('learn')
  el('tasks').onclick = () => book('practice')
  el('knots').onclick = () => book('challenge')
  el('closebook').onclick = close
  for (const v of ['learn', 'practice', 'challenge'] as const) el(v).onclick = () => choose(v)
  el('basics').onclick = () => {
    clear()
    game.start('dual', true)
  }
  for (const k of ids) el(k).onclick = () => start(k, mode)
  for (const id of ['enter', 'flat', 'withPost']) el(id).addEventListener('click', clear, true)
  el('lessonTitle').onclick = () => {
    if (m) {
      game.menu()
      book(m.mode)
    }
  }
  el('free').onclick = () => {
    clear()
    game.start('dual')
  }
  el('solo').onclick = () => {
    if (m) start(m.knot, 'challenge')
  }
  el('nextK').onclick = () => {
    if (m) start(m.knot === 'K01' ? 'K02' : 'K01', 'learn')
  }
  el('levels').onclick = () => (el('levelsK').hidden = !el('levelsK').hidden)
  for (let i = 0; i < 5; i++)
    el('help' + i).onclick = () => {
      if (i < 3) m?.help(i)
      else show(i === 3 ? 'step' : 'all')
      el('levelsK').hidden = true
    }
  el('watch').onclick = () => show('step')
  el('sample').onclick = () => show('result')
  el('fullDemo').onclick = () => show('all')
  el('endPlay').onclick = end
  el('loopPlay').onclick = () => {
    if (demo) {
      demo.time = demo.low
      demo.playing = true
    }
  }
  el('togglePlay').onclick = () => {
    if (demo) {
      if (demo.time >= demo.high) demo.time = demo.low
      demo.playing = !demo.playing
    }
  }
  el('slow').onclick = () => {
    if (demo) {
      demo.rate = demo.rate === 1 ? 0.5 : 1
      txt('slow', demo.rate === 1 ? '½×' : '1×')
    }
  }
  el('undo').onclick = () => restore(0)
  el('prior').onclick = () => restore(1)
  window.addEventListener(
    'keydown',
    (e) => {
      if (!catalog.hidden) {
        if (e.code === 'Escape') close()
        if (e.code === 'F8') e.stopImmediatePropagation()
      }
      if (demo && e.code === 'Escape') {
        e.preventDefault()
        end()
      }
      if (demo && e.code === 'F8') end()
    },
    true,
  )
  function snapshot(tick: number) {
    if (m) saves[m.index] = { restore: host.save(), level: m.level, tick }
  }
  let loadTest: Playback | null = null
  function stats() {
    return m
      ? {
          knot: m.knot,
          mode: m.mode,
          step: m.index + 1,
          total: m.steps.length,
          tip: m.message,
          help: m.level,
          demo: demo?.mode,
          complete: m.complete,
          rank: progress.rank(m.knot),
          verdict: m.verdict,
          checks: m.checks,
          checkMs: m.cost,
          checkMax: m.worst,
          observeMs: m.observeMs,
          guideMs,
          frames,
          checkpoints: saves.length,
          history: m.history,
        }
      : null
  }
  return {
    clear,
    stats,
    saveGesture() {
      const previous = m, index = m?.index ?? 0, level = m?.level ?? 0
      const history = saves.slice(), tick = m?.last ?? 0
      return () => {
        if (!m || previous !== m) return
        m.rewind(index, level, tick)
        saves.splice(0, saves.length, ...history)
        lastStep = -1
        rendered = true
      }
    },
    scheduled(ghost: boolean) {
      if (!m) return
      m.synthetic = true
      loadTest = ghost ? new Playback(m, 'all') : null
    },
    get active() {
      return !!m
    },
    reset(r: Rope) {
      if (!m) return
      end()
      m = new Mission(m.knot, m.mode, progress)
      loadTest = null
      saves.length = 0
      frames = guideMs = 0
      lastStep = -1
      rendered = true
      el('lesson').hidden = false
      el('levelsK').hidden = true
      document.body.classList.add('tying')
      txt('lessonMode', copy[m.mode] + '　 /　 Узлы ↗')
      el('knotTitle').innerHTML = portraits[m.knot] + knots[m.knot].name
      const rig = view.rig
      rig.switchLens(false)
      rig.home(new Vector3(0, 0.012, 0.145), new Vector3(0, 1, 0.00001), 1.18)
      snapshot(r.ticks)
    },
    observe(r: Rope, log: Recording) {
      const input = log.events.at(-1)?.input
      if (m && !demo && input && m.observe(r, input, log)) snapshot(r.ticks)
    },
    frame(r: Rope, t: number) {
      if (!m || !game.playing) return
      const time = performance.now()
      if (m.level || demo || rendered || loadTest) guide.draw(r, m, t, demo ?? loadTest)
      rendered = !!demo || (m.level > 0 && !m.complete)
      const done = m.complete
      el('successK').hidden = !done || !!demo
      el('taskK').hidden = done && !demo
      el('stepBar').hidden = !!demo || done || !m.level
      if (done) {
        txt('congrats', '✓　' + knots[m.knot].name + ' держится')
        txt('earned', copy.ranks[progress.rank(m.knot)] + ' · Осмотри узел правой кнопкой мыши')
        txt('nextK', knots[m.knot === 'K01' ? 'K02' : 'K01'].name + ' →')
      }
      if (demo) {
        const fi = demo.advance(t, m.knot)
        txt('togglePlay', demo.playing ? 'Пауза' : demo.time === demo.high ? 'Сначала' : 'Продолжить')
        txt(
          'instruct',
          demo.mode === 'result'
            ? 'Образец · ' + knots[m.knot].name
            : 'Показ　' + (fi + 1) + ' / ' + m.steps.length + '　' + m.steps[fi].title,
        )
        txt('tipK', 'Твоя попытка на паузе · ПКМ вращает камеру')
      } else if (!done) {
        if (lastStep !== m.index) {
          lastStep = m.index
          txt('stageText', 'Шаг ' + (m.index + 1) + ' из ' + m.steps.length)
          el('stepBar').querySelector('b')!.style.width = (100 * (m.index + 1)) / m.steps.length + '%'
        }
        const ready = m.stability.since >= 0
        const wrong = m.message && m.level > 0
        el('taskK').classList.toggle('warn', !!wrong)
        el('taskK').classList.toggle('good', m.index > 0 && r.ticks - m.lastStep < 640 && !wrong)
        txt(
          'instruct',
          ready ? 'Проверяем узел…' : m.level ? m.step.title : 'Свяжи узел и отпусти обе руки',
        )
        const feedback =
          m.verdict.status === 'UNKNOWN'
            ? 'Пока неясно · разведи концы и отпусти'
            : m.verdict.status === 'INCORRECT'
              ? m.verdict.reason
              : ''
        let tip = ready ? '' : wrong ? m.message : m.level ? m.step.tip : feedback || 'Esc · отпустить обе руки'
        if (hand.spatial && !ready) {
          const s = m.step
          if (tip.includes('Выбери левую') || tip.includes('Другая точка')) tip='Освободи лишнюю точку через × и нажми на подсветку'
          else if (!wrong && m.level) {
            if (s.action === 'take') tip='Короткий клик по подсветке оставит захват'
            else if (s.action === 'drop') tip='Нажми × на метке «'+(s.hand==='L'?'Круг':'Ромб')+'»'
            else if (s.action === 'raise' && s.target) tip='Тяни за точку и крути колесо вверх · цель '+(s.target[1]-6)+' мм'
            else if (s.action === 'release') tip='Нажми «Отпустить обе» и проверь результат'
            else tip=tip.replace(/^[QE] · /,'').replace('левой рукой','за край')
          } else if (!wrong && !feedback) tip='Нажми «Отпустить обе» для проверки'
          tip=tip.replace('подними её левой рукой','приподними её колесом')
          if (!wrong && m.level >= 2 && m.rim[1] && s.u===96 && s.frame>6 &&
              ['under','enter','raise','exit','lower'].includes(s.action)) {
            const pos=m.inside?(r.x[289]>m.height?'Над петлёй':'Внутри петли'):'Вне петли'
            tip=pos+' · '+tip
          }
        }
        txt('tipK',tip)
      }
      frames++
      guideMs += performance.now() - time
    },
  }
}
