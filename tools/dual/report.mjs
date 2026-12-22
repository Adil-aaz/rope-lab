import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const read = (key) => JSON.parse(readFileSync('results/' + key + '-03e.json'))
const data = read('summary'),
  short = read('perf'),
  long = read('perf-long'),
  mouse = read('latency')
const hash = createHash('sha256').update(readFileSync('artifacts/Rope-Lab-03E.html')).digest('hex')
for (const a of [short, long]) {
  assert.equal(a.sha256, hash)
  assert.equal(a.edge, mouse.edge)
  for (const { q, packets, trace } of a.rows) {
    assert.equal(
      q.ticks,
      packets.reduce((n, p) => n + p[3], 0),
    )
    assert.equal(q.ticks, trace.at(-1)[1])
  }
}
const all = [...short.rows, ...long.rows]
const fmt = (x, n = 2) => (x == null ? '—' : x.toFixed(n).replace('.', ','))
const tag = (id) => 'P0' + id
const names = [
  '',
  'Прежний захват',
  'Удержание двух концов',
  'Правая движется, левая держит',
  'Разведение и натяжение',
  'Формирование петли',
  'Проход B',
  'Смена ракурсов',
  'Непрерывное движение',
  'M06',
]
const main = [
  '| Сценарий | 03D-FIX | 03E | Темп физики | FPS | p95 подтверждения, мс | Статус |',
  '|---|---:|---|---:|---:|---:|---|',
]
const timing = [
  '| Опыт | Темп min / медиана / p95 / max | Мин. окно | Пик долга, мс | Дольше всего >50 мс | Пакеты/с | Worker p95, мс | мкс/такт | p95 до изменения, мс | Только Move, мс |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',
]
const physical = [
  '| Опыт | Такты | Подшаги | Откаты | Пары | Стол | Доп. проходы | Глубина, мм | Деформация, % | Скорость, м/с |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
]
const input = [
  '| Опыт | Команд | Темп | FPS | p95 подтверждения, мс | p95 изменения B, мс | p95 по прогонам, мс |',
  '|---|---:|---:|---:|---:|---:|---|',
]
const line = (table, values) => table.push('| ' + values.join(' | ') + ' |')
for (const { id, byRun: q, pooled: p, mouse: m, windows, maxContinuousLagAbove50ms: lag, status } of data) {
  const group = all.filter((r) => r.q.id === id)
  const cost = group
    .map((r) => (r.packets.reduce((n, row) => n + row[0], 0) * 1000) / r.q.ticks)
    .sort((a, b) => a - b)
  line(main, [
    tag(id),
    id === 1 ? '1,006×' : id === 9 ? '0,919×' : '—',
    names[id],
    fmt(q.rate.median, 4) + '×',
    fmt(q.fps.median),
    fmt(p.ack?.p95, 1),
    status,
  ])
  line(timing, [
    tag(id),
    ['min', 'median', 'p95', 'max'].map((k) => fmt(q.rate[k], 4)).join(' / '),
    fmt(windows.min, 3),
    fmt(1000 * q.peakLag.max, 1),
    fmt(lag.max, 1),
    fmt(q.hz.median, 1),
    fmt(p.worker.p95, 1),
    fmt(cost[2], 1),
    fmt(p.movement?.p95, 1),
    fmt(p.moves?.p95, 1),
  ])
  line(physical, [
    tag(id),
    ...['ticks', 'substeps', 'retries', 'pairs', 'floor', 'extra'].map((k) => q[k].median),
    fmt(q.depth.max * 1000, 6),
    fmt(q.strain.max * 100, 4),
    fmt(q.speed.max, 4),
  ])
  if (m)
    line(input, [
      tag(id),
      m.ack.n,
      fmt(m.rate.median, 4),
      fmt(m.fps.median),
      fmt(m.ack.p95, 1),
      fmt(m.movement.p95, 1),
      mouse.rows
        .filter((r) => r.id === id)
        .map((r) => fmt(r.ack, 1))
        .join(' / '),
    ])
}
const rows = short.rows.filter((r) => r.q.id === 6)
const ac = [short, long]
  .map((a) => a.power.map((p) => p.EstimatedChargeRemaining + '%').join(' → '))
  .join(', ')
const doc = [
  '# ROPE-03E · производительность',
  'Сводка по пяти измеряемым повторам каждого опыта. Подробности методики и ограничения сравнения приведены в [основном отчёте](ROPE-03E.md). Время измерялось в Edge ' +
    short.edge +
    '. Уровень заряда во время короткой серии и P08 соответственно — ' +
    ac +
    '. Число событий смены источника питания — ' +
    [short, mouse, long].map((a) => a.changes).join(', ') +
    ' (короткая серия, мышь, P08).',
  '## Физические команды',
  main.join('\n'),
  'В этой таблице задержка идёт от подачи команды на границе пакета до подтверждения Worker. Старые значения отражают исторические опыты с иным способом подачи ввода. Для P09 нет ручных команд.',
  '## Отставание и отклик',
  timing.join('\n'),
  'Темп — отношение подтверждённого физического времени к прошедшему реальному. Мин. окно — наихудшее из последовательных окон длиной не менее 250 мс. Долг считается от начала измерения по настенным часам, включая возможный отброс времени планировщиком. Длительность превышения дана в мс между первой и последней последовательными кадровыми отсечками выше 50 мс. Одиночная отсечка даёт ноль. Частота пакетов и вычислительные затраты на такт — медианы по пяти прогонам. p95 вычислен по всем наблюдениям своего типа внутри серии. Для движения берутся команды с обнаруженным изменением точки. Grab может предшествовать реальному движению на десятки миллисекунд.',
  '## Автоматизированный поток событий указателя',
  input.join('\n'),
  'События pointermove подаются после захвата мышью. Время измерено до нового подтверждённого события и до первого наблюдения смещения B начиная с подтверждения, с дискретностью кадра. Указатель и клавиши управляются Playwright. Это отдельная серия.',
  '## Работа решателя',
  physical.join('\n'),
  'Счётчики — медианы итогов за прогон. Пары и стол суммируют активные контакты на тактах, а не уникальные места касания. Последние три столбца — максимумы за пять прогонов. У P06 счётчики пакетов начинаются с первой кадровой отсечки после формирования, такты ' +
    rows.map((r) => r.first).join(', ') +
    '. Пики безопасности накоплены от начала попытки. У P08 длительности в секундах — ' +
    long.rows.map((r) => fmt(r.q.seconds, 4)).join(', ') +
    '.',
  'Максимум одновременных запросов к Worker — ' +
    Math.max(...all.map((r) => r.q.queue)) +
    '. Ошибок страницы — ' +
    [short, long, mouse].reduce((n, a) => n + a.errors.length, 0) +
    '. SHA-256 автономной страницы — ' +
    hash +
    '.',
  '[Короткие прогоны](../results/perf-03e.json) · [Длинные прогоны](../results/perf-long-03e.json) · [События указателя](../results/latency-03e.json) · [Статистики](../results/summary-03e.json)',
]
writeFileSync('docs/ROPE-03E-performance.md', doc.join('\n\n') + '\n')
console.log(main.join('\n'))
