import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
export const base = '697862d46a2e9bae490d0b5a3fcccac30789bba4'
// Private, ignored stand. No checkout, no changes to the reference branch.
export async function revision(tag, transform = (file, s) => s) {
  const dir = mkdtempSync(join(tmpdir(), 'rope03d-' + tag + '-'))
  writeFileSync(dir + '/package.json', '{"type":"module"}')
  const files =
    tag === 'base'
      ? execFileSync('git', ['ls-tree', '--name-only', base + ':src/physics'], { encoding: 'utf8' })
          .trim()
          .split(/\r?\n/)
      : readdirSync('src/physics')
  for (const file of files.filter((f) => f.endsWith('.ts'))) {
    const path = 'src/physics/' + file
    const s =
      tag === 'base'
        ? execFileSync('git', ['show', base + ':' + path], { encoding: 'utf8' })
        : readFileSync(path, 'utf8')
    writeFileSync(dir + '/' + file, transform(file, s.replaceAll('\r', '')))
  }
  const lib = {}
  for (const f of ['model', 'manipulation', 'metrics', 'selfScenes', 'materials', 'bundle', 'self'])
    Object.assign(lib, await import(pathToFileURL(dir + '/' + f + '.ts')))
  for (const f of readdirSync(dir)) unlinkSync(join(dir, f))
  rmdirSync(dir)
  return lib
}
