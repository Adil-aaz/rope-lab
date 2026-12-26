import { readFileSync, writeFileSync } from 'node:fs'
const read = (name: string) => readFileSync(name, 'utf8')
const page = read('dist/index.html')
  .replace(
    /<script type="module" crossorigin src="([^"]+)"><\/script>/,
    (_, file) =>
      '<script type="module">' + read('dist' + file).replaceAll('</script', '<\\/script') + '</script>',
  )
  .replace(
    /<link rel="stylesheet" crossorigin href="([^"]+)">/,
    (_, file) => '<style>' + read('dist' + file) + '</style>',
  )
const notice = read('src/physics/angle.ts').split('*/')[0].slice(2)
writeFileSync(
  'dist/Rope-R01-FIX.html',
  page +
    '\n<!--\n' +
    'Rope pull 2.wav by Huggy13ear (CC BY 4.0). https://freesound.org/people/Huggy13ear/sounds/138958/ https://creativecommons.org/licenses/by/4.0/ HQ preview cut, filtered, layered and pitch varied.\n' +
    notice +
    '\n' +
    read('node_modules/three/LICENSE') +
    '\n-->\n',
)
