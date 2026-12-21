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
writeFileSync('dist/Rope-Lab-03C.html', page + '\n<!--\n' + read('node_modules/three/LICENSE') + '\n-->\n')
