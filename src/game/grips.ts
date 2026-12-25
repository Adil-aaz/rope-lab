import { MOUSE, Vector2, Vector3 } from 'three'
import { selectPoint } from '../camera.ts'
import type { viewer } from '../view.ts'
import type { Rope } from '../physics/model.ts'
import { at, sides, type Side, type Manipulation, type XYZ } from '../physics/manipulation.ts'
import { TableDrag, clearance, heightMM, keepGrip, layersAt, liftDelta, type Scheme } from './spatial.ts'
import './grips.css'

type State = { r: Rope; c: Manipulation }
export type GripHost = {
  save(): () => void
  pause(paused: boolean): void
  hints(): boolean
}
type Hooks = GripHost & {
  current(): State | null
  chosen(): Side
  select(side: Side): void
  gain(): number
  active(): boolean
  locked(): boolean
}
type Gesture = {
  id: number; side: Side; initial: Vector2; drag: TableDrag
  existing: boolean; moved: boolean; latch: boolean; restore: () => void
}
const el = (id: string) => document.getElementById(id)!
const button = (id: string) => el(id) as HTMLButtonElement
const put = (id: string, label: string) => {
  const node = el(id)
  if (node.textContent !== label) node.textContent = label
}
const consume = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation() }
const prefs = 'rope.r01.controls'
const names = { Left: 'Круг', Right: 'Ромб' }
const keys = { Left: 'KeyQ', Right: 'KeyE', drop: 'KeyR', section: 'KeyV', layers: 'KeyX' }
const labels = { Left: 'Круг', Right: 'Ромб', drop: 'Отпустить выбранный', section: 'Вид сбоку', layers: 'Слои' }
type Key = keyof typeof keys

export function grips(view: ReturnType<typeof viewer>, host: Hooks) {
  const { canvas, rig, controls } = view
  const root = document.createElement('div')
  root.id = 'gripDesk'
  root.innerHTML = `
    <canvas id="gripLines"></canvas>
    <div id="gripDock" class="surface">
      <button id="undoGrip" title="Отменить действие (Ctrl+Z)">↶ Назад</button>
      <button id="tapMove" aria-pressed="false" title="Выбрать точку и вести её без зажатой кнопки">Вести кликами</button>
      <button id="precise" aria-pressed="false">Точно</button>
      <button id="pickLayer" aria-pressed="false" title="Выбрать ветвь в месте пересечения">Слои</button>
      <button id="dropBoth">Отпустить обе</button>
    </div>
    <div id="gripCamera" class="surface">
      <button data-view="top">Сверху</button><button data-view="three">3D</button>
      <button data-view="focus" title="Вернуть в кадр">Фокус</button>
      <button data-view="projection" id="gripLens"></button>
      <button id="showSection" aria-pressed="true">Разрез</button>
    </div>
    <div id="gripHint" role="status"></div>
    <div id="gripMeter" class="surface" hidden>
      <div class="meterTop"><b id="gripName"></b><span id="gripStateText"></span></div>
      <canvas id="sideView" width="344" height="154" aria-label="Вертикальный разрез у выбранного захвата"></canvas>
      <div id="distance"></div><small id="clearance"></small>
      <div class="nudge"><button id="downGrip" aria-label="Опустить">−</button><button id="upGrip" aria-label="Поднять">+</button><button id="dropOne">Отпустить</button></div>
    </div>
    <div id="layerList" hidden class="surface"></div>
    ${sides.map(h => '<div class="gripTag '+h+'" id="tag'+h+'" hidden><button id="select'+h+'">'+names[h]+'</button><button id="drop'+h+'" aria-label="Отпустить · '+names[h]+'" title="Отпустить">×</button></div>').join('')}`
  el('hud').append(root)
  el('preferences').insertAdjacentHTML('afterbegin', `
    <label>Захваты<select id="gripMode"><option value="hybrid">C · Клик и тяга</option><option value="rings">B · Два кольца</option><option value="classic">04D · Классика</option></select></label>
    <details id="keySet"><summary>Клавиши новых захватов</summary>
    ${Object.entries(labels).map(([id,label])=>'<label>'+label+'<button id="bind'+id+'"></button></label>').join('')}
    <small id="bindHint">Нажмите кнопку и выберите букву. Esc — отмена.</small></details>`)
  const select = el('gripMode') as HTMLSelectElement
  const originalHelp = el('reference').innerHTML
  let mode: Scheme = 'hybrid', section = true, fine = false, clickMove = false, layered = false
  let changing: Key | null = null
  const mapping = { ...keys }
  try {
    const v = JSON.parse(localStorage.getItem(prefs) ?? '{}')
    if (['hybrid','rings','classic'].includes(v.mode)) mode=v.mode
    if (typeof v.section === 'boolean') section = v.section
    if (typeof v.clickMove === 'boolean') clickMove = v.clickMove
    for (const key of Object.keys(keys) as Key[])
      if (/^Key[A-Z]$/.test(v.mapping?.[key])) mapping[key] = v.mapping[key]
  } catch { /* Storage is optional in a local file. */ }
  const enabled = () => mode !== 'classic' && host.active()
  const allowed = () => enabled() && !host.locked()
  let drag: Gesture | null = null, hover = -1, explicit: Side | null = null
  const history: (()=>void)[] = []
  let notice = '', expires = 0
  const hint = (s: string) => { notice=s; expires=performance.now()+2000 }
  const cursor = new Vector2(), pixel = new Vector2()
  let painted = false
  const mark = el('gripLines') as HTMLCanvasElement
  const ctx = mark.getContext('2d')!
  const small = (el('sideView') as HTMLCanvasElement).getContext('2d')!
  const world = new Vector3()
  const screen = (p: XYZ) => view.point(world.fromArray(p))
  const locate = (e: MouseEvent) => {
    const rect=canvas.getBoundingClientRect()
    pixel.set(e.clientX-rect.left,e.clientY-rect.top)
    cursor.set(2*pixel.x/rect.width-1,1-2*pixel.y/rect.height)
  }
  const buttons = () => {
    for (const [id,v] of Object.entries({tapMove:clickMove,precise:fine,showSection:section,pickLayer:layered}))
      el(id).setAttribute('aria-pressed',String(v))
    for (const k of Object.keys(keys) as Key[]) put('bind'+k,changing===k?'…':mapping[k].slice(3))
  }
  function configure() {
    const live=enabled()
    document.body.classList.toggle('newGrips',live)
    root.hidden=!live
    select.value=mode
    el('keySet').hidden=mode==='classic'
    controls.mouseButtons.MIDDLE = live ? MOUSE.PAN : MOUSE.DOLLY
    if (!live || host.locked()) closeLayers()
    buttons()
  }
  function help() {
    el('reference').innerHTML = mode==='classic' ? originalHelp : [
      ['Клик','Оставить захват на участке'],
      ['Тянуть',mode==='hybrid'?'Свободный участок отпускается, занятый остаётся':'Оставить точку после движения'],
      ['Колесо','Вести по высоте. Shift — точнее'],
      ['Пробел / ПКМ','Оставить временный захват во время тяги'],
      ['× на метке','Отпустить только эту точку'],
      ['Слои','Нажать на перекрытие и выбрать ветвь'],
      ['Вести кликами','Выбрать точку, вести без кнопки, нажать ещё раз'],
      ['ПКМ / СКМ','Вращать / сдвигать камеру'],
      ['1–4 / F / O','Виды, фокус и проекция'],
      ['Esc / Ctrl+Z','Отменить жест или пауза / назад'],
    ].map(([a,b])=>'<div><kbd>'+a+'</kbd>'+b+'</div>').join('')
  }
  function save() {
    try { localStorage.setItem(prefs,JSON.stringify({mode,section,clickMove,mapping})) }
    catch { el('persist').hidden=false }
    buttons()
  }
  select.onchange=()=>{ mode=select.value as Scheme; explicit=null; configure();save();help() }
  for(const key of Object.keys(keys) as Key[]) button('bind'+key).onclick=()=>{changing=key;buttons()}
  el('shade').addEventListener('click',e=>{
    if (!(e.target as HTMLElement).closest('#keySet')) {changing=null;buttons()}
  })
  window.addEventListener('keydown',e=>{
    if(!changing || el('shade').hidden || !el('keySet').hasAttribute('open')) {changing=null;return}
    if (e.ctrlKey||e.altKey||e.metaKey) return
    consume(e)
    if(e.code!=='Escape') {
      if (!/^Key[A-Z]$/.test(e.code)||['KeyO','KeyF'].includes(e.code)||
          Object.entries(mapping).some(([k,v])=>k!==changing&&v===e.code)) {
        put('bindHint','Занято или недоступно. Выберите другую букву.');return
      }
      mapping[changing]=e.code
    }
    changing=null;save();put('bindHint','Нажмите кнопку и выберите букву. Esc — отмена.')
  },true)
  const camera = (id: string) => {
    if (!drag && allowed()) { hover=-1; closeLayers();view.preset(host.current()!.r,id) }
  }
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-view]'))
    b.onclick=()=>camera(b.dataset.view!)
  button('showSection').onclick=()=>{section=!section;save()}
  button('precise').onclick=()=>{fine=!fine;buttons()}
  button('tapMove').onclick=()=>{
    if(drag) finish()
    clickMove=!clickMove;save()
  }
  function closeLayers() {
    layered=false
    el('layerList').hidden=true
    el('pickLayer').setAttribute('aria-pressed','false')
  }
  button('pickLayer').onclick=()=>{
    if(!allowed()||drag)return
    if(layered)closeLayers()
    else {layered=true;buttons();hint('Нажмите на пересечение и выберите ветвь')}
  }
  function remember(fn:()=>void) {
    if(history.length===12) history.shift()
    history.push(fn)
  }
  function stop() {
    const old=drag
    drag=null
    hover=-1
    closeLayers()
    if (!old) return
    controls.enabled=true
    canvas.style.cursor=''
    delete canvas.dataset.action
    if (old.id>=0 && canvas.hasPointerCapture(old.id)) canvas.releasePointerCapture(old.id)
  }
  function reset() {
    stop();history.length=0;explicit=null;expires=0
  }
  function undo() {
    if (!allowed())return
    const restore=drag?.restore ?? history.pop()
    stop()
    if(restore) { restore(); hint('Действие отменено') }
  }
  button('undoGrip').onclick=undo
  function drop(side?:Side) {
    if(!allowed())return
    if(drag)finish()
    const c=host.current()!.c
    if (side ? !c.getGrip(side) : !c.grip && !c.right) return
    remember(host.save())
    for (const h of sides) if(!side || side===h) c.release(h)
    explicit=null
    closeLayers()
  }
  button('dropBoth').onclick=()=>drop()
  button('dropOne').onclick=()=>drop(host.chosen())
  function selectSide(h: Side) {
    if(!allowed() || drag)return
    host.select(h)
    explicit=h
  }
  for(const side of sides) {
    button('drop'+side).onclick=()=>drop(side)
    button('select'+side).onclick=()=>selectSide(side)
  }
  function move(s: State) {
    if(!drag)return
    const g=drag.drag.goal
    g.x=Math.max(-1.07,Math.min(1.07,g.x))
    g.y=Math.max(s.r.mat.diameter/2,Math.min(.94,g.y))
    g.z=Math.max(-.58,Math.min(.58,g.z))
    s.c.move(g.toArray() as XYZ,drag.side)
  }
  function nudge(dx:number,dy:number,dz:number) {
    if(!allowed())return
    const s=host.current()!, h=host.chosen(),g=s.c.getGrip(h)
    if(!g)return
    if(!drag)remember(host.save())
    const p = drag?.drag.goal ?? new Vector3(...g.goal)
    const step = (fine ? .0012 : .006)*host.gain()
    p.x=Math.max(-1.07,Math.min(1.07,p.x+dx*step))
    p.y=Math.max(s.r.mat.diameter/2,Math.min(.94,p.y+dy*step))
    p.z=Math.max(-.58,Math.min(.58,p.z+dz*step))
    if(drag)drag.moved=true
    s.c.move(p.toArray() as XYZ,h)
  }
  button('upGrip').onclick=()=>nudge(0,1,0)
  button('downGrip').onclick=()=>nudge(0,-1,0)
  function finish() {
    const g=drag
    if (!g)return
    const s=host.current()
    if(s&&!keepGrip(mode,g.existing,g.moved,g.latch))s.c.release(g.side)
    if (g.moved || !g.existing) remember(g.restore)
    stop()
  }
  function latch() {
    if(drag && !drag.existing && mode==='hybrid'){
      drag.latch=!drag.latch
      hint(drag.latch?'Останется на месте':'Отпустится при завершении')
    }
  }
  function pick(s: State) {
    const args=[rig.camera,s.r,cursor,canvas.clientHeight,rig.aspect] as const
    const visible=selectPoint(...args,false,view.obstacle)
    // Keep end magnets only when an unrelated strand does not cover the end.
    const tip=selectPoint(...args,true,view.obstacle)
    return visible>=0 && Math.abs(visible-tip)>2 ? visible : tip
  }
  function start(s: State,u:number,id:number,park=false) {
    if(u<0)return
    const c=s.c
    const near=sides.filter(h=>{
      const g=c.getGrip(h)
      if(!g||Math.abs(g.u-u)>2.2)return false
      const [x,y]=screen(at(s.r,g.u))
      return Math.hypot(x-pixel.x,y-pixel.y)<18
    }).sort((a,b)=>Math.abs(c.getGrip(a)!.u-u)-Math.abs(c.getGrip(b)!.u-u))[0]
    const side=near??(explicit&&!c.getGrip(explicit)?explicit:sides.find(h=>!c.getGrip(h)))
    if(!side){hint('Оба заняты · нажмите × у нужной точки');return}
    const existing=!!near
    const restore=host.save()
    if(!existing && !c.grab(s.r,u,side)){hint('Слишком близко · выберите другой участок');return}
    explicit=null
    host.select(side)
    if(park) { if(!existing)remember(restore); return }
    rig.cancel()
    controls.enabled=false
    drag={id,side,existing,restore,initial:pixel.clone(),moved:false,latch:clickMove,
      drag:new TableDrag(rig.camera,cursor,c.getGrip(side)!.goal)}
    canvas.style.cursor='grabbing'
    canvas.dataset.action='hold'
    if(id>=0)canvas.setPointerCapture(id)
  }
  function layers(s: State) {
    const list=el('layerList')
    const hits=layersAt(rig.camera,s.r,cursor)
    if(hits.length<2 || view.obstacle){
      hint(view.obstacle?'Выберите видимую точку у стойки':'Нажмите точнее на пересечение')
      return
    }
    list.replaceChildren()
    list.hidden=false
    list.style.left=Math.max(8,Math.min(innerWidth-208,pixel.x+19))+'px'
    list.style.top=Math.max(8,Math.min(innerHeight-222,pixel.y-20))+'px'
    for(const [i,{u}] of hits.slice(0,4).entries()) {
      const b=document.createElement('button')
      const p=at(s.r,u)
      b.textContent=(i?'Дальше '+(i+1):'Ближняя')+' · '+heightMM(p[1],s.r.mat.diameter)+' мм'
      b.onpointerenter=()=>{hover=u}
      b.onclick=()=>{
        if(!allowed() || !layered || s.r!==host.current()?.r)return
        const [x,y]=screen(at(s.r,u))
        pixel.set(x,y)
        closeLayers()
        start(s,u,-1,true)
        hover=-1
      }
      list.append(b)
    }
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!enabled()||host.locked()||e.metaKey||e.ctrlKey)return
    if(e.button===1 && !drag) return
    if (drag) {
      consume(e)
      if (e.button===2)latch()
      else if (e.button===0 && drag.id<0)finish()
      return
    }
    if(e.button!==0)return
    const s=host.current()!
    locate(e)
    consume(e)
    if(layered){layers(s);return}
    const u=pick(s)
    if(e.altKey && u>=0) {rig.local(new Vector3(...at(s.r,u)));return}
    if(rig.dir.y<.08){hint('Вид сбоку · для движения нажмите «Сверху»');return}
    start(s,u,clickMove?-1:e.pointerId)
  },true)
  canvas.addEventListener('contextmenu',e=>{if(enabled())consume(e)})
  canvas.addEventListener('pointermove',e=>{
    if(!allowed())return
    locate(e)
    const s=host.current()!
    if (!drag) {
      if(!e.buttons){hover=pick(s);canvas.style.cursor=hover>=0?'pointer':'grab'}
      return
    }
    if (drag.id>=0 && drag.id!==e.pointerId)return
    consume(e)
    if(e.button===2&& (e.buttons&2))latch()
    if(drag.id>=0 && e.button===0 && !(e.buttons&1)){finish();return}
    if(!drag.moved && pixel.distanceTo(drag.initial)<5)return
    drag.moved=true
    drag.drag.move(rig.camera,cursor)
    move(s)
  },true)
  canvas.addEventListener('pointerup',e=>{
    if(drag && e.pointerId===drag.id){consume(e);finish()}
  },true)
  const cancel=(pause:boolean)=>{
    if(!allowed())return
    if(drag)undo()
    if(pause)host.pause(true)
  }
  for(const type of ['lostpointercapture','pointercancel'] as const)
    canvas.addEventListener(type,e=>{if(drag && e.pointerId===drag.id)cancel(false)},true)
  window.addEventListener('blur',()=>cancel(true))
  document.addEventListener('visibilitychange',()=>{ if(document.hidden)cancel(true) },true)
  canvas.addEventListener('pointerleave',()=>{hover=-1})
  canvas.addEventListener('wheel',e=>{
    if(!allowed()||e.ctrlKey)return
    consume(e)
    locate(e)
    const s=host.current()!
    if(!drag) {
      const u=pick(s)
      rig.zoom(cursor,e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?180:1),
        u>=0?new Vector3(...at(s.r,u)):undefined)
      return
    }
    drag.moved=true
    drag.drag.goal.y+=liftDelta(e.deltaY,e.deltaMode,fine||e.shiftKey,host.gain())
    move(s)
  },{capture:true,passive:false})
  const presets: Record<string,string>={Digit1:'three',Digit2:'top',Digit3:'front',Digit4:'side',
    KeyO:'projection',KeyF:'focus',Home:'home'}
  window.addEventListener('keydown',e=>{
    if (!allowed() || e.defaultPrevented || e.metaKey || e.altKey ||
        e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)return
    const k=e.code
    if(e.ctrlKey) {if(k==='KeyZ'){consume(e);if(!e.repeat)undo()}return}
    if(k==='Escape'){
      consume(e)
      if(!e.repeat){if(drag)undo();else if(layered)closeLayers();else host.pause(true)}
    } else if(k==='Space'&&drag) {consume(e);if(!e.repeat)latch()}
    else if (presets[k]) {consume(e);if(!e.repeat)camera(presets[k])}
    else if(!drag) {
      if (k.startsWith('Arrow')&&host.current()!.c.getGrip(host.chosen())) {
        consume(e)
        nudge(+(k==='ArrowRight')-+(k==='ArrowLeft'),0,+(k==='ArrowDown')-+(k==='ArrowUp'))
      }
      if(e.repeat)return
      if(k===mapping.Left)selectSide('Left')
      else if(k===mapping.Right)selectSide('Right')
      else if(k===mapping.drop)drop(host.chosen())
      else if(k===mapping.section)button('showSection').click()
      else if(k===mapping.layers)button('pickLayer').click()
      else return
      consume(e)
    }
  })
  function meter(s: State) {
    const {c,r}=s, h=host.chosen(),g=c.getGrip(h)
    el('gripMeter').hidden=!g
    if(!g)return
    const p=at(r,g.u), d=r.mat.diameter, gap=clearance(r,g.u)
    const actual=heightMM(p[1],d), wanted=heightMM(g.goal[1],d)
    put('gripName',names[h])
    put('gripStateText',drag?'Веду':'Держу')
    put('distance',actual+' мм от стола')
    const delta=Math.abs(actual-wanted)
    put('clearance',gap?(gap.above?'Выше':'Ниже')+' · '+(gap.margin>0?'зазор '+gap.margin+' мм':
      gap.separation<d*.3?'у края':'мало места'):delta>2?'Цель '+wanted+' мм':actual?'Над поверхностью':'На столе')
    el('sideView').hidden=!section
    if(!section)return
    const a=small
    a.setTransform(2,0,0,2,0,0)
    a.clearRect(0,0,172,77)
    const k=59/Math.max(.055,p[1]+d,g.goal[1]+d,(gap?.peer[1]??0)+d)
    a.fillStyle='#b6966d';a.fillRect(0,68,172,1)
    const bar=(x:number,y:number,color:string)=>{
      const rad=k*d/2
      a.fillStyle=color
      a.beginPath();a.roundRect(x,68-y*k-rad,68,rad*2,rad);a.fill()
    }
    if(gap)bar(42,gap.peer[1],'#dfbd86')
    bar(62,p[1],h==='Left'?'#84dbef':'#80e6ba')
    a.strokeStyle='#fffc';a.setLineDash([3,3]);a.beginPath()
    a.moveTo(4,68-g.goal[1]*k);a.lineTo(162,68-g.goal[1]*k);a.stroke()
    a.setLineDash([])
    a.fillStyle='#fffae3';a.font='11px Segoe UI'
    a.fillText('Цель',4,Math.max(11,64-g.goal[1]*k))
  }
  // Project once and avoid covering a strand or the other label with a button.
  let path = new Float32Array(0)
  function draw(s:State) {
    if(!enabled())return
    const {r,c}=s, w=canvas.clientWidth, h=canvas.clientHeight
    if(mark.width!==w || mark.height!==h){mark.width=w;mark.height=h}
    if (painted) ctx.clearRect(0,0,w,h)
    painted = !!(c.grip || c.right || hover>=0)
    button('undoGrip').disabled=host.locked() || (!drag&&!history.length)
    button('dropBoth').disabled=host.locked() || (!c.grip&&!c.right)
    put('gripLens',rig.camera===rig.perspective?'Перспектива':'Ортография')
    const status=expires>performance.now()?notice:drag?
      (!keepGrip(mode,drag.existing,true,drag.latch)?'Отпустится · пробел или ПКМ, чтобы оставить':
      clickMove?'Нажмите на стол, чтобы закончить':'Колесо меняет высоту · точка останется'):
      layered?'Выберите ветвь на пересечении':clickMove?'Клик по верёвке · клик в цели':
      mode==='rings'?'Клик оставляет точку · × отпускает её':'Клик — оставить · тянуть — переместить и отпустить'
    el('gripHint').hidden=host.locked() || (!drag && expires<=performance.now() && !layered &&
      (!host.hints()||document.body.classList.contains('tying')))
    put('gripHint',status)
    if(!drag && hover>=0 && !rig.flight) {
      const [x,y]=screen(at(r,hover))
      ctx.strokeStyle='#ffefc3';ctx.lineWidth=2
      ctx.beginPath();ctx.arc(x,y,12,0,Math.PI*2);ctx.stroke()
    }
    const leftPos=c.grip && screen(at(r,c.grip.u))
    const rightPos=c.right && screen(at(r,c.right.u))
    // Identity is fixed. Only the leader line changes side when grips cross.
    const circleFirst=!leftPos||!rightPos||leftPos[0]<=rightPos[0]
    if(path.length<2*(r.n+1))path=new Float32Array(2*(r.n+1))
    if (leftPos || rightPos) for (let i=0;i<=r.n;i++) {
      world.fromArray(r.x,3*i).project(rig.camera)
      path[2*i]=(1+world.x)*w/2
      path[2*i+1]=(1-world.y)*h/2
    }
    let firstTag: number[] | null = null
    for(const side of sides) {
      const tag=el('tag'+side), g=c.getGrip(side)
      tag.hidden=!g
      if(!g)continue
      const left=side==='Left', chosen=host.chosen()===side
      const p=at(r,g.u), [x,y]=screen(p),[tx,ty]=screen(g.goal)
      const [sx,sy]=screen([p[0],0,p[2]])
      const color=left?'#8bdeff':'#8cefc7'
      ctx.strokeStyle=color;ctx.lineWidth=1.4
      if(p[1]>r.mat.diameter && Math.hypot(sx-x,sy-y)>9) {
        ctx.beginPath();ctx.ellipse(sx,sy,9,4,0,0,Math.PI*2);ctx.stroke()
        ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(sx,sy);ctx.lineTo(x,y);ctx.stroke()
        ctx.setLineDash([])
      }
      if(Math.hypot(tx-x,ty-y)>12) {
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(tx,ty);ctx.stroke()
        ctx.beginPath();ctx.arc(tx,ty,4,0,Math.PI*2);ctx.stroke()
      }
      ctx.save();ctx.translate(x,y);ctx.beginPath()
      if(left)ctx.arc(0,0,11,0,Math.PI*2)
      else{ctx.rotate(Math.PI/4);ctx.rect(-8,-8,16,16)}
      ctx.lineWidth=chosen?5:4;ctx.strokeStyle='#10211d';ctx.stroke()
      ctx.lineWidth=chosen?3:1.6;ctx.strokeStyle=color;ctx.stroke();ctx.restore()
      let a=0,b=0,best=Infinity
      const sign=left===circleFirst?-1:1
      for (const [dx,dy] of [[80,53],[80,-53],[126,12],[36,93],[-80,53],[-80,-53],[-36,93]]) {
        const u=Math.max(8,Math.min(w-105,x+sign*dx-46))
        const v=Math.max(86,Math.min(h-120,y+(left?-dy:dy)-17))
        let cost=0
        if(firstTag && Math.abs(firstTag[0]-u)<101 && Math.abs(firstTag[1]-v)<44)cost+=1000
        if ((u<225 || u>w-290) && Math.abs(v+17-h/2)<168)cost+=150
        if (v>h-185 && Math.abs(u+46-w/2)<260)cost+=120
        for(let i=0;i<=r.n;i++) {
          if (Math.abs(path[2*i]-u-46)<65 && Math.abs(path[2*i+1]-v-17)<36) cost++
        }
        if(cost<best){best=cost;a=u;b=v}
        if(!cost)break
      }
      firstTag=[a,b]
      tag.style.transform='translate('+Math.round(a)+'px,'+Math.round(b)+'px)'
      tag.classList.toggle('chosen',chosen)
      ctx.beginPath();ctx.moveTo(x,y+(b+16<y?-13:13));ctx.lineTo(a+45,b+16);ctx.stroke()
    }
    meter(s)
  }
  configure();help()
  return {enabled,draw,configure,reset,stop, get moving(){return !!drag}, get hover(){return hover}}
}
