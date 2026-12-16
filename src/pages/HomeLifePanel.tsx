import {PetDiary} from './PetDiary'
import type {Shared} from './HouseClock'
import {useState} from 'react'
import {Button} from '../components/ui'
import {nature,rank} from '../lib/petFeelings'
import {gatherings,traits} from '../lib/homeLife'
import {projects,progress,rooms} from '../lib/homeWorld'
import type {LifeInfo,mountHome} from './homeScene'
import type {Species} from '../components/petModel'

type Props={
  shared?:Shared
  actors:{kind:Species;name:string}[];pet:number;life?:LifeInfo;done:number
  scene:ReturnType<typeof mountHome>|null;zone:string;focus:(n:number)=>void
  show:()=>void;follow:(n:number)=>void
}
export function HomeLifePanel({shared,actors,pet,life,done,scene,zone,focus,show,follow}:Props){
  const [sound,setSound]=useState(false),[error,warn]=useState('')
  const [time,change]=useState(-1)
  const friend=life?.friends[pet],actor=actors[pet]
  const timeText=(at:number)=>new Date(at).toLocaleString('ru-RU',{timeZone:zone,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})
  const hour=life?Math.floor(life.hour*60):0
  const mind=shared?.sync.minds?.[pet]
  const meters=[['Энергия','energy'],['Сытость','food'],['Игры','play'],['Общение','company']] as const
  return <section className="space-y-3 rounded-2xl border border-amber-100/20 bg-gradient-to-br from-teal-950 to-slate-950 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-base text-amber-100">Живая семья</strong>
      <span className="tabular-nums">{hour<360||hour>=1320?'🌙':'☀️'} {String(Math.floor(hour/60)).padStart(2,'0')}:{String(hour%60).padStart(2,'0')}</span>
    </div>
    {friend&&<>
      <p><strong>{actor.name} · {nature[actor.kind][0]}</strong> · {traits[actor.kind][2]}</p>
      {mind?.needs?<PetDiary mind={mind} actors={actors} pet={pet} zone={zone}/>:<>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">{meters.map(([title,key])=>
        <label key={key} className="text-xs">{title} · {Math.round(friend[key])}%
          <progress className="block h-2 w-full accent-teal-300" max={100} value={friend[key]}/></label>)}</div>
      {!!friend.habit&&<p>Любимое место · {friend.habit}</p>}
      </>}
      {friend.partner!==undefined?<p>♥ {actors[friend.partner].name} · {rank(friend.hearts)} · {friend.hearts}/6</p>:
        <p>Пока Искра дома одна. Для парных игр выбери своего спутника или пригласи желающих показать питомцев в гостиной.</p>}
    </>}
    <div className="flex flex-wrap gap-1">{gatherings.map(([place,label],i)=>
      <Button key={i} variant="soft" disabled={!scene||(i!==5&&actors.length<2)} onClick={()=>{
        follow(-1);focus(place)
        if(shared)shared.send('meet',place,pet,i)
        else scene?.gather(i,pet)
        show()
      }}>{label}</Button>)}</div>
    {life?.bondNotice&&<p role="status" className="text-amber-100">{life.bondNotice}</p>}
    <p className="text-xs text-mist-300">{shared?'Общие встречи не добавляют сердечек. Чтобы укрепить дружбу, выбери «Личная игра».':'Запусти парную встречу и дождись конца, чтобы укрепить дружбу. Прогулки без команды и повторы дел не добавляют сердечек.'}</p>
    <div className="flex flex-wrap items-center gap-2">
      {!shared&&<select aria-label="Распорядок дня" className="min-h-11 max-w-full rounded-xl bg-slate-900 px-2" value={time} onChange={e=>{
        const n=Number(e.target.value);change(n);scene?.speed(n)
      }}>
        <option value={-1}>Время семьи</option><option value={-2}>День за 30 минут</option>
        <option value={7}>Утро</option><option value={12}>День</option><option value={19}>Вечер</option><option value={23}>Ночь</option>
      </select>}
      <Button variant="soft" aria-pressed={sound} disabled={!scene} onClick={async()=>{
        try{await scene?.sound(!sound);setSound(!sound);warn('')}catch{warn('Браузер заблокировал звук.')}
      }}>{sound?'Выключить звуки':'Включить звуки'}</Button>
      <Button variant="soft" disabled={!scene} onClick={()=>{try{scene?.photo()}catch{warn('Не удалось сохранить снимок.')}}}>Семейное фото</Button>
    </div>
    {error&&<p role="alert">{error}</p>}
    <details>
      <summary className="cursor-pointer py-2 font-semibold text-amber-100">Строим вместе · {projects.filter(p=>progress(done,p)===1).length} из {projects.length}</summary>
      <p className="mb-2">Каждое одобренное дело продвигает стройку. Монеты не тратятся.</p>
      <div className="grid gap-2 sm:grid-cols-2">{projects.map(p=>{
        const amount=progress(done,p)
        return <button key={p.name} className="rounded-xl bg-white/10 p-3 text-left" onClick={()=>{follow(-1);focus(p.zone);show()}}>
          <strong>{p.name} ↗</strong> · {Math.round(100*amount)}%
          <progress aria-label={p.name} className="block h-2 w-full accent-amber-300" max={1} value={amount}/>
          <span className="text-xs">{amount===1?'Построено':amount>0?'Осталось дел · '+(p.start+p.cost-done):'Начало после '+p.start+' дел'}</span>
        </button>
      })}</div>
    </details>
    {!shared&&<details>
      <summary className="cursor-pointer py-2 font-semibold text-amber-100">Летопись дома · {life?.entries.length??0}</summary>
      {!!life?.away.length&&<div className="my-2 rounded-xl bg-white/10 p-3">
        <strong>Пока тебя не было</strong><p>Так мог пройти день по распорядку дома.</p>
        {life.away.map(e=><p key={e.at}>{timeText(e.at)} · {e.title}</p>)}
      </div>}
      {life?.entries.map((e,i)=><p key={i} className="border-b border-white/10 py-2">{timeText(e.at)} · {e.title}</p>)}
      {!life?.entries.length&&<p>После первого занятия здесь появится воспоминание.</p>}
      <p className="mt-2 text-xs text-mist-300">{life?.saved?'Последние 20 событий сохраняются в этом браузере для твоего профиля.':'Браузер не разрешил сохранять летопись.'} Снимки скачиваются на устройство.</p>
    </details>}
    <p className="text-xs text-mist-300">Питомцы сами отдыхают и едят. Их игры, встречи и ускорение времени не закрывают задания и не меняют награды. На паузе и при отключённом движении виден неподвижный кадр.</p>
    <p className="sr-only">Доступно комнат и зон · {rooms.length-1}</p>
  </section>
}
