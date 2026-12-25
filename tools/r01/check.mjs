// Keep the 04D fixtures and checks intact. Route only generated output to R01.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
mkdirSync('results/R01', { recursive: true })
mkdirSync('dist/r01', { recursive: true })
for (const name of process.argv.includes('--browser') ? ['regression'] : ['validate','bunch']) {
  const path = 'dist/r01/' + name + '.mjs'
  const source = readFileSync('tools/knots/' + name + '.mjs', 'utf8')
    .replace("writeFileSync(dir + 'validation.json'", "writeFileSync('results/R01/validation.json'")
    .replace('results/04D/random-bunch.json','results/R01/random-bunch.json')
    .replaceAll('dist/Rope-04D.html','dist/Rope-R01.html')
    .replaceAll('-04d.json','-r01.json')
    .replace('results/04D/regression.json','results/R01/regression.json')
    .replace('results/validation-', 'results/R01/validation-')
  writeFileSync(path,source)
  execFileSync(process.execPath,[path],{stdio:'inherit'})
}
