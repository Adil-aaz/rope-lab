import { readFileSync, writeFileSync } from 'node:fs'
const repeat = process.argv.includes('--repeat')
const prefix = repeat ? 'repeat-' : ''
const { app, core } = JSON.parse(readFileSync('results/' + prefix + 'summary-fix.json'))
const { rows } = JSON.parse(readFileSync('results/' + prefix + 'app-fix.json'))
const n = (x, k = 3) => x.toFixed(k).replace('.', ',')
const s = (a, k = 3) => [a.min, a.median, a.p95, a.max].map((x) => n(x, k)).join(' / ')
const text = [
  '# ROPE-03D-FIX · Измерения Edge',
  '',
  'В группах из четырёх чисел указаны минимум, медиана, p95 и максимум. При шести измерениях p95 равен максимуму. Варианты A, B, C означают ядро 03D, JS FIX и JS FIX с модулем WASM для пола соответственно.',
  '',
  '## Ядро за 96 тактов в Worker, мс',
  '',
  '| Сценарий и N | A | B | C |',
  '|---|---:|---:|---:|',
]
if (repeat) {
  text[0] += ' при сетевом питании'
  text.length = 4
}
for (const [id, q] of Object.entries(core ?? {}))
  text.push(
    '| ' +
      id.replace('_', ' · ') +
      ' | ' +
      Object.values(q)
        .map((a) => s(a, 1))
        .join(' | ') +
      ' |',
  )
text.push(
  '',
  '## Прогоны приложения в порядке исполнения',
  '',
  'Темп рассчитывается по принятому модельному времени. Задержки в таблице приведены для захвата. Для M06 показаны длительность, время Session.run, смена вида и фактически принятый такт.',
  '',
  '| № | Вариант | Захват × | M06 × | FPS захват / M06 | p95 команды / движения, мс | M06 с / расчёт с | Такт | Кадры камеры | CPU % |',
  '|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|',
)
const p = (a) => n([...a].sort((x, y) => x - y)[Math.ceil(0.95 * a.length) - 1], 1)
rows.forEach(({ v, free: f, m06: m, meta }, i) =>
  text.push(
    '| ' +
      [
        i + 1,
        v,
        n(f.rate),
        n(m.rate),
        n(f.fps, 1) + ' / ' + n(m.fps, 1),
        p(f.latency) + ' / ' + p(f.response),
        n(m.seconds) + ' / ' + n(m.ms / 1000),
        m.ticks,
        m.movingFrames,
        n(100 * meta.cpuBusy, 1),
      ].join(' | ') +
      ' |',
  ),
)
for (const scene of ['free', 'm06']) {
  text.push(
    '',
    '## ' + (scene === 'free' ? 'Свободный захват' : 'M06 и камера'),
    '',
    '| Величина | A | B | C |',
    '|---|---:|---:|---:|',
  )
  for (const [key, label, k] of [
    ['rate', 'Темп ×', 3],
    ['fps', 'FPS', 1],
    ['wall', 'Реальное время, с', 3],
    ['lag', 'Отставание, с', 3],
    ['debt', 'Остаток в планировщике, с', 3],
    ['hz', 'Состояний/с', 1],
    ['ack', 'Принятие команды, мс', 1],
    ['response', 'Перемещение конца, мс', 1],
    ['compute', 'Расчёт пакета, мс', 2],
    ['worker', 'Обработка в Worker, мс', 2],
    ['copy', 'Копирование массивов, мс', 3],
    ['outbound', 'До входа в Worker, мс', 3],
    ['return', 'До обработки ответа, мс', 3],
    ['commit', 'Принятие состояния, мс', 3],
    ['total_compute', 'Весь расчёт, мс', 1],
    ['total_worker', 'Всё время в Worker, мс', 1],
    ['total_copy', 'Сумма копирования, мс', 1],
    ['cpuDraw', 'Вызовы отрисовки, мс', 1],
    ['total_ticks', 'Такты', 1],
    ['total_substeps', 'Принятые подшаги', 1],
    ['total_retries', 'Повторы', 1],
    ['depth', 'Глубина, м', 8],
    ['strain', 'Относительная деформация', 6],
  ]) {
    if (!app.A[scene][key]) continue
    text.push('| ' + label + ' | ' + [...'ABC'].map((v) => s(app[v][scene][key], k)).join(' | ') + ' |')
  }
}
text.push(
  '',
  'Расчёт, копирование и время Worker вложены. Рендеринг и физика идут параллельно. Разность времён двух контекстов включает ожидание очереди, передачу и квантование таймера. Малые отрицательные оценки отдельных интервалов оставлены как измерены. Глубина и деформация в пакетах являются накопленными максимумами. Медиана этих величин не является медианой мгновенных значений.',
  '',
  '[Сырые пакеты](../results/app-fix.json) · [Окна ядра](../results/core-fix.json) · [Все статистики](../results/summary-fix.json)',
)
if (repeat)
  text[text.length - 1] =
    '[Сырые пакеты](../results/repeat-app-fix.json) · [Все статистики](../results/repeat-summary-fix.json)'
writeFileSync('docs/ROPE-03D-FIX-' + prefix + 'tables.md', text.join('\n') + '\n')
