import { cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { build } from 'vite'
const sha = '116f20822a4080e9ebd65071d01eaec4b1bd3b46'
const read = (file) => readFileSync(file, 'utf8')
for (const variant of 'ABC') {
  const root = 'dist/fix-' + variant
  mkdirSync(root, { recursive: true })
  for (const f of ['src', 'index.html']) cpSync(f, root + '/' + f, { recursive: true })
  if (variant === 'A') {
    for (const file of ['contact', 'vectorBend', 'self', 'model', 'metrics']) {
      const path = 'src/physics/' + file + '.ts'
      writeFileSync(root + '/' + path, execFileSync('git', ['show', sha + ':' + path]))
    }
  }
  const init =
    variant === 'C'
      ? "import {Contact} from './physics/contact.ts'\n" +
        read('tools/fix/wasm.mjs') +
        "\ninstall(Contact,Uint8Array.from(atob('" +
        readFileSync('tools/fix/plane.wasm').toString('base64') +
        "'),c=>c.charCodeAt(0)))\n"
      : ''
  writeFileSync(root + '/src/solver.worker.ts', init + read('src/solver.worker.ts'))
  writeFileSync(
    root + '/src/micro.mjs',
    init +
      read('tools/fix/micro.mjs') +
      '\n' +
      read('tools/fix/trace.mjs')
        .split('export function trace')[0]
        .replace(/^import.*$/gm, ''),
  )
  if (variant === 'B') continue
  await build({ root, logLevel: 'error' })
  const offline = read('tools/offline.ts').replaceAll("'dist", "'" + root + '/dist')
  writeFileSync(root + '/offline.ts', offline)
  execFileSync(process.execPath, [root + '/offline.ts'])
}
