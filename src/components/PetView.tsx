import type { Look } from '../lib/wardrobe'
import { traits } from '../lib/friendship'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Species } from './petModel'
import type { mountPet } from './petScene'
import { Button } from './ui'
import './petView.css'

type Props={kind:Species;look?:Look; level:number; festive?:boolean; night?:boolean; reaction?:unknown; children:ReactNode; onPet?:()=>void}

export function PetView({children,...props}:Props){
  const [open,show]=useState(false)
  const [failed,fail]=useState(false)
  const [trick,play]=useState(0)
  return <div className="text-center">
    {open?<Stage key={props.kind} {...props} fallback={()=>{show(false);fail(true)}}/>:
      <div key={trick} className={trick?'friend-trick':''} data-kind={props.kind}>{children}</div>}
    {!open && props.kind!=='fox' && props.level>=20 &&
      <Button className="friend-action m-1" variant="ghost" onClick={()=>play(trick+1)}>Трюк «{traits[props.kind][5]}»</Button>}
    {failed && <p role="status" className="p-2 text-sm">Не удалось открыть 3D. Доступен обычный вид.</p>}
    <Button className="my-1" variant="soft" onClick={()=>{fail(false);show(!open)}}>
      {open?'Вернуться в 2D':props.kind==='fox'?'Искра в 3D':'Зверёк в 3D'}
    </Button>
  </div>
}

function Stage({kind,level,look,festive=false,night=false,reaction,onPet,fallback}:Omit<Props,'children'> & {fallback:()=>void}){
  const ref=useRef<HTMLCanvasElement>(null)
  const scene=useRef<ReturnType<typeof mountPet>|null>(null)
  const [ready,setReady]=useState(false)
  const [joy,pet]=useState(0)
  const [rest,setRest]=useState(night)
  const drag=useRef<{start:number;previous:number;moved:boolean}|null>(null)
  const style=JSON.stringify(look??{})
  const latest=useRef(style)
  latest.current=style
  useEffect(()=>{scene.current?.dress(JSON.parse(style))},[style])
  const fail=useRef(fallback)
  fail.current=fallback
  useEffect(()=>{
    let cancelled=false
    const canvas=ref.current!
    const lost=()=>fail.current()
    canvas.addEventListener('webglcontextlost',lost)
    setReady(false)
    import('./petScene').then(({mountPet})=>{
      if(cancelled)return
      scene.current=mountPet(canvas,kind,level,festive,JSON.parse(latest.current))
      setReady(true)
    }).catch(()=>{if(!cancelled)fail.current()})
    return ()=>{
      cancelled=true
      canvas.removeEventListener('webglcontextlost',lost)
      scene.current?.dispose()
      scene.current=null
    }
  },[kind,level,festive])
  useEffect(()=>{setRest(night)},[night])
  useEffect(()=>{
    if(ready)scene.current?.react(rest,!!joy||!!reaction && !rest)
  },[ready,rest,joy,reaction])
  useEffect(()=>{
    if(!joy)return
    const timer=setTimeout(()=>pet(0),1400)
    return ()=>clearTimeout(timer)
  },[joy])
  return <div className="pet-view">
    <div className="pet-sky" data-legend={look?.sky==='aurora'}>
      <canvas key={level+"-"+festive} ref={ref} aria-label={kind==='fox'?'Искра в объёме':'Объёмный спутник'} role="img"
        onPointerDown={e=>{
          if(!e.isPrimary)return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current={start:e.clientX,previous:e.clientX,moved:false}
        }}
        onPointerMove={e=>{
          if(!e.isPrimary)return
          const b=e.currentTarget.getBoundingClientRect(), d=drag.current
          if(d){
            if(Math.abs(e.clientX-d.start)>5)d.moved=true
            if(d.moved && e.clientX!==d.previous)scene.current?.turn((e.clientX-d.previous)*5/b.width)
            d.previous=e.clientX
          }else scene.current?.gaze(2*(e.clientX-b.left)/b.width-1,2*(e.clientY-b.top)/b.height-1)
        }}
        onPointerUp={e=>{
          if(!e.isPrimary)return
          if(drag.current&&!drag.current.moved){pet(n=>n+1);onPet?.()}
          drag.current=null
        }}
        onLostPointerCapture={()=>{drag.current=null}}
        onPointerLeave={()=>scene.current?.gaze(0,0)}/>
      {!ready && <span role="status">Загружаю 3D…</span>}
      {!!joy && <strong aria-live="polite">♥</strong>}
    </div>
    <p className="pt-2 text-sm">Веди вбок для поворота. Коснись, чтобы погладить.</p>
    <div className="flex flex-wrap justify-center gap-1 py-1">
      <Button variant="ghost" aria-label="Повернуть влево" onClick={()=>scene.current?.turn(-Math.PI/4)}>↶</Button>
      <Button variant="ghost" onClick={()=>scene.current?.turn(0)}>Прямо</Button>
      <Button variant="ghost" aria-label="Повернуть вправо" onClick={()=>scene.current?.turn(Math.PI/4)}>↷</Button>
      <Button variant="ghost" onClick={()=>{pet(n=>n+1);onPet?.()}}>Погладить</Button>
      {kind!=='fox' && level>=20 && <Button className="friend-action" variant="ghost" onClick={()=>{setRest(false);scene.current?.trick()}}>Трюк «{traits[kind][5]}»</Button>}
      <Button variant="ghost" onClick={()=>{pet(0);setRest(!rest)}}>{rest?'Разбудить':'Уложить спать'}</Button>
    </div>
  </div>
}
