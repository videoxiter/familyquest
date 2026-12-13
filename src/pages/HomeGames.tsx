import { useState,useRef,useEffect } from 'react'
import { Button } from '../components/ui'

type Play=(action:string)=>void
function Race({play}:{play:Play}){
  const [scores,set]=useState([0,0])
  const [turn,next]=useState(0)
  const [roll,last]=useState(0)
  const win=scores.indexOf(16)
  function step(){
    const n=1+Math.floor(Math.random()*6)
    const end=Math.min(16,scores[turn]+n)
    last(n);set(scores.map((s,i)=>i===turn?end:s));next(1-turn)
    play(end===16?'Победа':'Танцы')
  }
  return <div className="space-y-2">
    <p>Передавайте устройство по очереди. Побеждает первый, кто дойдёт до 16.</p>
    <div className="grid grid-cols-4 gap-1">{Array.from({length:16},(_,i)=>
      <span className="rounded-lg bg-white/10 p-2 text-center" key={i}>{i+1} {scores[0]===i+1?'🦊':''}{scores[1]===i+1?'🐾':''}</span>)}</div>
    <p role="status">{win>=0?'Победил игрок '+(win+1):'Ходит игрок '+(turn+1)}{roll>0?' · Выпало '+roll:''}</p>
    <Button onClick={()=>{if(win<0)step();else{set([0,0]);next(0);last(0)}}}>{win<0?'Бросить кубик':'Ещё партия'}</Button>
  </div>
}
function Puzzle({play}:{play:Play}){
  const [grid,set]=useState([1,0,2,2,1,0,0,2,1])
  const [turn,next]=useState(0)
  const win=grid.every((n,i)=>n===i%3)
  return <div className="space-y-2">
    <p>Соберите вместе три одинаковые радуги. В каждом ряду нужны солнце, лист и капля. Касание меняет символ.</p>
    <div className="grid grid-cols-3 gap-1">{grid.map((v,i)=>
      <Button key={i} variant={v===i%3?'primary':'soft'} disabled={win} aria-label={'Клетка '+(i+1)+' · '+['Солнце','Лист','Капля'][v]} onClick={()=>{
        const values=grid.map((n,j)=>i===j?(n+1)%3:n)
        set(values);next(turn+1)
        if(values.every((n,j)=>n===j%3))play('Победа')
      }}>{['☀️','🍃','💧'][v]}</Button>)}</div>
    <p role="status">{win?'Вместе получилось! Ходов · '+turn:'Ходит игрок '+(turn%2+1)}</p>
    {win&&<Button onClick={()=>{set(grid.map(()=>Math.floor(Math.random()*3)));next(0)}}>Новая радуга</Button>}
  </div>
}
function Trail({play}:{play:Play}){
  const [n,set]=useState(0)
  const [msg,say]=useState('')
  const track=['Бревно','Ветка','Лужа','Арка','Кочка','Ветка','Лужа']
  return <div className="space-y-2">
    <p>Прыгайте через лужи, кочки и брёвна. Под веткой и аркой нужно пригнуться. Играйте по очереди.</p>
    <progress className="w-full" max={track.length} value={n}/>
    <p role="status">{n===track.length?'Финиш!':(n+1)+' / 7 · '+track[n]+' · '+msg}</p>
    {n===track.length?<Button onClick={()=>{set(0);say('')}}>Снова на старт</Button>:['Прыжок','Пригнуться'].map((a,i)=>
      <Button className="mr-2" key={a} onClick={()=>{
        if(Boolean(i)===['Ветка','Арка'].includes(track[n])){
          set(n+1);say('');play(n===6?'Победа':i?'Наклон':'Полоса')
        }else say('Попробуй другое движение')
      }}>{a}</Button>)}
  </div>
}
function Band({piano,play}:{piano:boolean;play:Play}){
  const sound=useRef<AudioContext|null>(null)
  const [instrument,set]=useState(0)
  const [error,warn]=useState(false)
  const [song,record]=useState<number[]>([])
  useEffect(()=>()=>{void sound.current?.close()},[])
  function perform(keys:number[]){
    try{
      const ctx=sound.current??=new AudioContext()
      void ctx.resume().catch(()=>warn(true))
      keys.forEach((v,i)=>{
        const start=ctx.currentTime+.29*i
        const src=ctx.createOscillator(),gain=ctx.createGain()
        src.type=instrument===1?'triangle':'sine'
        src.frequency.value=[262,294,330,349,392,440,494,523][v]*(instrument===2?.52:1)
        if(instrument===2)src.frequency.exponentialRampToValueAtTime(45,start+.14)
        gain.gain.setValueAtTime(.001,start)
        gain.gain.linearRampToValueAtTime(.12,start+.014)
        gain.gain.exponentialRampToValueAtTime(.001,start+(instrument===2?.21:.65))
        src.connect(gain);gain.connect(ctx.destination);src.start(start);src.stop(start+.67)
      })
    }catch{warn(true)}
    play(keys.length===1?'Музыка':'Танцы')
  }
  const notes=['До','Ре','Ми','Фа','Соль','Ля','Си','До ↑']
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-1">{['Колокольчики','Пианино','Барабан'].map((v,i)=>
      <Button key={v} disabled={i===1&&!piano} variant={instrument===i?'primary':'soft'} onClick={()=>set(i)}>{v}{i===1&&!piano?' · 8 дел':''}</Button>)}</div>
    <p>Нажимай ноты. Питомцы станцуют под последние 12.</p>
    <div className="grid grid-cols-4 gap-1">{notes.map((v,i)=>
      <Button variant="ghost" key={i} onClick={()=>{perform([i]);record([...song,i].slice(-12))}}>{v}</Button>)}</div>
    <p>{song.map(i=>notes[i]).join(' · ')}</p>
    <Button disabled={!song.length} onClick={()=>perform(song)}>Сыграть и станцевать</Button>
    <Button variant="ghost" onClick={()=>record([])}>Очистить</Button>
    {error&&<p role="alert">Браузер не смог воспроизвести звук.</p>}
  </div>
}
export function HomeGames({piano,play}:{piano:boolean;play:Play}){
  const [game,set]=useState(0)
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-1">{['Настольная гонка','Радуга вдвоём','Полоса препятствий','Оркестр'].map((v,i)=>
      <Button key={v} variant={i===game?'primary':'soft'} onClick={()=>set(i)}>{v}</Button>)}</div>
    {game===0?<Race play={play}/>:game===1?<Puzzle play={play}/>:game===2?<Trail play={play}/>:<Band piano={piano} play={play}/>}
  </div>
}
