import { useState } from 'react'
import { friendship, milestones, traits } from '../lib/friendship'
import { Button, Card } from './ui'
import type { Kind } from './Animal'

export function Bond({done}:{done:number}){
  const {level,current,next,remaining}=friendship(done)
  return <Card className="space-y-3">
    <div className="flex items-center gap-3">
      <span className="grid size-14 shrink-0 place-items-center rounded-full border-2 border-teal-300 bg-teal-950 text-xl font-bold text-teal-100">{level}</span>
      <div><h2 className="font-bold text-amber-100">{current[1]}</h2><p className="text-sm">Дружба · одобрено дел {done}</p></div>
    </div>
    <progress className="block h-2 w-full accent-teal-300" aria-label="Уровень дружбы" value={level} max={50}/>
    <p>{next?'До «'+next[1]+'» осталось дел — '+remaining+'. Откроется награда «'+next[2]+'».':'Все награды дружбы открыты!'}</p>
    <details>
      <summary className="cursor-pointer py-3 text-accent">Все уровни и награды</summary>
      <p className="mb-3 text-sm text-mist-300">Начинаешь с уровня 1. Дальше уровень равен числу одобренных дел до 50. Смена спутника и перерывы сохраняют дружбу.</p>
      {milestones.map(([n,title,prize])=><div key={n} className="flex gap-3 border-t border-white/10 py-2">
        <b className="w-12 shrink-0 text-teal-200">{level>=n?'✓ ':''}{n}</b>
        <div>{title}<p className="text-sm text-mist-300">{prize}</p></div>
      </div>)}
    </details>
  </Card>
}

const symbols=['☀️','🌙','⭐','🌲']
export function Pattern(){
  const [seq,set]=useState<number[]>([])
  const [step,advance]=useState(0)
  const [show,reveal]=useState(true)
  const [miss,error]=useState(false)
  const win=step===seq.length
  function start(){
    set(Array.from({length:4},()=>Math.floor(Math.random()*4)))
    advance(0);reveal(true);error(false)
  }
  return <div className="space-y-3">
    <p>Запомни четыре знака, затем повтори их по порядку.</p>
    {win?<><p role="status">{seq.length>0?'Все четыре верны! Дай ласту!':''}</p>
      <Button onClick={start}>{seq.length?'Новый узор':'Показать узор'}</Button></>:show?
      <><p className="text-2xl">{seq.map(i=>symbols[i]).join(' ')}</p><Button onClick={()=>reveal(false)}>Скрыть и повторить</Button></>:
      <><p role="status">{miss?'Попробуй другой знак. ':''}Верно · {step} из 4</p>
        <div className="grid grid-cols-4 gap-1">{symbols.map((s,i)=><button className="min-h-12 rounded-xl bg-white/10 text-xl" key={s} onClick={()=>{
          error(seq[step]!==i)
          if(seq[step]===i)advance(step+1)
        }}>{s}</button>)}</div>
        <Button variant="ghost" onClick={()=>{advance(0);error(false);reveal(true)}}>Посмотреть снова</Button></>}
  </div>
}

function Toy({kind}:{kind:Kind}){
  const [at,move]=useState(4)
  const [score,catchToy]=useState(0)
  return <div className="space-y-2">
    <p role="status">{score===5?'Поймали! Дай лапу!':'Коснись игрушки пять раз. Поймано · '+score+' из 5'}</p>
    {score===5?<Button onClick={()=>catchToy(0)}>Играть ещё</Button>:
      <div className="grid grid-cols-3 gap-1">{Array.from({length:9},(_,i)=>
        <div className="grid h-14 place-items-center rounded-xl bg-teal-950" key={i}>
          {i===at?<button className="size-full text-3xl" aria-label="Поймать игрушку" onClick={e=>{
            catchToy(score+1)
            move((at+1+Math.floor(Math.random()*8))%9)
            if(e.detail===0)requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('[aria-label="Поймать игрушку"]')?.focus())
          }}>{traits[kind][4]}</button>:<span aria-hidden="true">·</span>}
        </div>)}</div>}
  </div>
}

function Together({kind}:{kind:Kind}){
  const [secret,set]=useState<number>()
  const [misses,guess]=useState<number[]>([])
  const [ready,pass]=useState(false)
  const found=secret!==undefined && misses.includes(secret)
  return <div className="space-y-2">
    <p role="status">{found?'Нашли вместе! Попыток — '+misses.length:secret===undefined?'Первый игрок, спрячь игрушку в одном из шести домиков. Второй пока отворачивается.':!ready?'Передай устройство второму игроку.':'Второй игрок, найди игрушку! Первый может подсказывать «левее» или «правее».'}</p>
    {found?<Button onClick={()=>{set(undefined);guess([]);pass(false)}}>Поменяться ролями</Button>:
      secret!==undefined&&!ready?<Button onClick={()=>pass(true)}>Начать поиск</Button>:
      <div className="grid grid-cols-3 gap-2">{Array.from({length:6},(_,i)=>
        <button key={i} className="min-h-12 rounded-xl bg-indigo-950 disabled:opacity-60" disabled={misses.includes(i)}
          onClick={()=>secret===undefined?set(i):guess([...misses,i])}>{misses.includes(i)?'Пусто':'🏡 '+(i+1)}</button>)}</div>}
    {found && <p className="text-2xl">{traits[kind][4]}</p>}
  </div>
}

export function Play({kind,done}:{kind:Kind;done:number}){
  return <Card className="space-y-2">
    <h2 className="font-bold text-amber-100">Игры с другом</h2>
    <details><summary className="cursor-pointer py-3 text-accent">{traits[kind][4]} Поймай игрушку</summary><Toy kind={kind}/></details>
    {done>=40 && <details><summary className="cursor-pointer py-3 text-accent">Прятки вдвоём</summary><Together kind={kind}/></details>}
    <p className="text-sm text-mist-300">Играем без таймера и без монет.</p>
  </Card>
}
