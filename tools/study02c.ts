import { studyC } from './checks02c.ts'
import { writeFileSync } from 'node:fs'
const result = studyC()
writeFileSync('results/self-02c.json', JSON.stringify(result, null, 2) + '\n')
console.log(result.T10, result.T11, result.T12)
if (!result.T10.pass || !result.T11.pass || !result.T12.pass) process.exitCode = 1
