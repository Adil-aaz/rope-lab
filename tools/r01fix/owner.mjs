// Runs entirely from the packaged artifacts, independent of Git and dist.
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const out='owner-results/'+new Date().toISOString().replace(/[:.]/g,'-')+'/'
mkdirSync(out,{recursive:true})
const hw=()=>{
 try{
   const ps='$c=Get-CimInstance Win32_ComputerSystem; $p=Get-CimInstance Win32_Processor | Select-Object -First 1; $v=Get-CimInstance Win32_VideoController | Where-Object CurrentRefreshRate | Select-Object -First 1; $b=Get-CimInstance Win32_Battery | Select-Object -First 1; [pscustomobject]@{model=$c.Model;ram=$c.TotalPhysicalMemory;cpu=$p.Name;gpu=$v.Name;hz=$v.CurrentRefreshRate;power=$b.BatteryStatus;width=$v.CurrentHorizontalResolution;height=$v.CurrentVerticalResolution} | ConvertTo-Json -Compress'
   return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',ps],{encoding:'utf8',windowsHide:true}))
 }catch{return {status:'UNKNOWN'}}
}
const quick=process.argv.includes('--quick')
const legacy=process.argv.includes('--legacy')
const test=(legacy?'04D-R01-':'')+(quick?'quick':'pairs')
const host={test,node:process.version,start:hw()}
const save=()=>writeFileSync(out+'equipment.json',JSON.stringify(host,null,2))
save()
console.log(out,host)
if(![2,3,6,7,8,9].includes(host.start.power)||!(host.start.hz>=55))
 console.warn('Check AC power and display refresh before using results for acceptance.')
for(const [file,hash] of Object.entries(JSON.parse(readFileSync('tools/r01fix/artifacts.json'))))
 assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),hash)
const run=(name,...args)=>execFileSync(process.execPath,['tools/r01fix/'+name+'.mjs',...args],{stdio:'inherit',env:{...process.env,ROPE_OUT:out}})
try{
 if(legacy){
   // Run the original R01 harness with only import, artifact and output paths changed.
   const input=readFileSync('tools/r01/perf.mjs','utf8')
     .replaceAll("from '../","from './tools/")
     .replaceAll('dist/Rope-R01.html','artifacts/R01/Rope-R01.html')
     .replace("const out='results/R01/'","const out='"+out+"'")
   assert.ok(input.includes("const out='"+out+"'"))
   execFileSync(process.execPath,['--input-type=module','-',...(quick?[]:['--long'])],
     {input,stdio:['pipe','inherit','inherit']})
 }else{
   run('bench',test)
   run('worker','--short')
   run('summary',test)
 }
} finally{host.end=hw();save()}
