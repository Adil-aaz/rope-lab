// Isolated snapshots in dist. No checkout and no imports from a different solver.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
export const ref='c56c95c04f8147b06f41d86bae789bb0c15908a7'
export const out='results/R01-FIX/'
mkdirSync(out,{recursive:true})
export const read=f=>readFileSync(f,'utf8').replaceAll('\r','')
export const json=f=>JSON.parse(read(f))
export const save=(name,v)=>writeFileSync(out+name+'.json', JSON.stringify(v,null,2))
export const hash=(r)=>createHash('sha256').update(r.x).update(r.v).digest('hex')
export const logs={
  K01:json('results/04D/K01.json'), K02:json('results/04D/K02.json'),
  S09:json('results/R01/random-bunch.json')[0].log,
}
export const stats=a=>{
  const b=a.slice().sort((u,v)=>u-v), n=b.length
  return {n,mean:a.reduce((s,v)=>s+v,0)/n,median:b[n>>1],p95:b[Math.ceil(.95*n)-1],p99:b[Math.ceil(.99*n)-1],max:b.at(-1)}
}
const originals=new Map()
export function source(file,base){
  const path='src/physics/'+file
  if(!base)return read(path)
  if(!originals.has(path)) originals.set(path,execFileSync('git',['show',ref+':'+path],{encoding:'utf8'}).replaceAll('\r',''))
  return originals.get(path)
}
export async function variant(tag,base,change=(_,s)=>s){
  const root='dist/lab-'+tag+'/'
  mkdirSync(root,{recursive:true})
  for(const f of readdirSync('src/physics').filter(f=>f.endsWith('.ts')))
    writeFileSync(root+f,change(f,source(f,base)))
  const lib={}
  for(const f of ['session','manipulation','materials','self','pairs','model']){
    Object.assign(lib,await import(pathToFileURL(root+f+'.ts').href))
  }
  return lib
}
export function fresh(lib,log){
  return new lib.Session({state:structuredClone(log.initial),serial:0,stats:{lost:0,D:0,maxDepth:0,slideLoss:0,peakSpeed:0,peakStrain:0,totalWork:0}})
}
export function extra(lib,id){
  const {r,c}=lib.bench(id,96,lib.workshopMaterial())
  if(id==='bollard') {
    c.grab(r,48,'Left')
    c.move([0,.025,-.145],'Left')
  }
  return {initial:lib.checkpoint(r,c,0).state,events:[{tick:0,input:lib.controls(r,c,null,0)}],end:900}
}
