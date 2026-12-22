import { readFileSync, writeFileSync } from 'node:fs'
const { curves } = JSON.parse(readFileSync('results/calibration-04b.json'))
const palette = { A: '#a74e21', B: '#7a679a', D: '#00766d' }
const svg = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 790" width="1200" height="790" role="img"><title>Проверка продольной податливости. Прямое нагружение, 1,44 м</title><rect width="1200" height="790" fill="#fcfaf5"/><g font-family="Segoe UI, sans-serif" fill="#243040">',
]
const label = (x, y, t, size = 14, align = 'start') =>
  svg.push(`<text x="${x}" y="${y}" font-size="${size}" text-anchor="${align}">${t}</text>`)
const line = (x, y, u, v, c = '#dedbd3', width = 1) =>
  svg.push(`<path d="M${x} ${y} L${u} ${v}" stroke="${c}" stroke-width="${width}"/>`)
label(44, 44, 'ROPE   /   04B     Прямая верёвка под нагрузкой', 26)
label(44, 74, 'Длина 1,44 м     ·     96 сегментов     ·     1920 Гц     ·     Сила приложена к концам', 16)
let i = 0
for (const [key, name] of Object.entries({
  A: 'A = C   ·   150 Н',
  B: 'B   ·   900 Н',
  D: 'D   ·   900 Н',
})) {
  const x = 644 + 170 * i++
  line(x, 42, x + 28, 42, palette[key], 4)
  label(x + 36, 47, name)
}
function panel(index, title, unit, ticks) {
  const x = 80 + 580 * (index % 2),
    y = 136 + 310 * Math.floor(index / 2),
    w = 488,
    h = 208
  const xx = (a) => x + (w * a) / (index ? 3 : 1.6),
    yy = (a) => y + h * (1 - (a - ticks[0]) / (ticks.at(-1) - ticks[0]))
  label(x, y - 18, title, 18)
  for (const a of ticks) {
    line(x, yy(a), x + w, yy(a), a === 0 ? '#8a9396' : '#e3ded4')
    label(x - 12, yy(a) + 5, String(a).replace('.', ','), 14, 'end')
  }
  for (const t of index ? [0, 0.5, 1, 1.5, 2, 2.5, 3] : [0, 0.4, 0.8, 1.2, 1.6]) {
    line(xx(t), y, xx(t), y + h, t === 1.5 ? '#ba9359' : '#e3ded4')
    label(xx(t), y + h + 24, String(t).replace('.', ','), 14, 'middle')
  }
  label(x + w, y + h + 48, unit, 14, 'end')
  if (index) label(xx(1.5) + 8, y + 19, 'разгрузка', 12)
  for (const [k, col] of Object.entries(palette)) {
    const q = curves.filter((a) => a.id === k)
    const pairs = index
      ? q.at(-1).series.map((a) => [a[0], a[index] * [1, 100, 1, 1000][index]])
      : [[0, 0], ...q.map((a) => [100 * a.loaded.strain, a.loaded.tension])]
    const pts = pairs.map(([u, v]) => xx(u).toFixed(2) + ',' + yy(v).toFixed(2)).join(' ')
    svg.push(
      `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${k === 'B' ? 3 : 1.75}" opacity="${k === 'B' ? 0.7 : 1}" stroke-linejoin="round"/>`,
    )
    if (!index)
      for (const [u, v] of pairs.slice(1))
        svg.push(`<circle cx="${xx(u)}" cy="${yy(v)}" r="4" fill="${col}"/>`)
  }
}
panel(0, 'Сила после 1,5 с, Н', 'Удлинение, %', [0, 0.5, 1, 1.5, 2, 2.5])
panel(1, 'Удлинение, %', 'Время, с', [-1.5, -0.75, 0, 0.75, 1.5, 2.25, 3])
panel(2, 'Натяжение слева, Н', 'Время, с', [-0.5, 0, 0.5, 1, 1.5, 2, 2.5])
panel(3, 'Механическая энергия, мДж', 'Время, с', [0, 20, 40, 60, 80])
label(
  44,
  763,
  'Временные ряды при 2,2 Н с шагом 3,125 мс. Захваты отключены. У A и C совпадают все кривые, у B и D совпадает статика.',
  15,
)
writeFileSync('results/calibration-04b.svg', svg.join('\n') + '</g></svg>\n')
