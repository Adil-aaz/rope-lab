import { studyD } from './checks02d.ts'
import { writeFileSync } from 'node:fs'
const report = studyD()
writeFileSync('results/manipulation-02d.json', JSON.stringify(report, null, 2) + '\n')
console.log(report.tests)
if (!report.pass) process.exitCode = 1
