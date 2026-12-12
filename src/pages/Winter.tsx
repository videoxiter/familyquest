import { useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { plural } from '../lib/format'
import { rpc } from '../lib/api'
import type { Profile } from '../lib/types'
import { Fox } from '../components/Adventure'
import { Button, Card, Spinner } from '../components/ui'
import './winter.css'
import { Chimes, Greeting, Medals, PostOffice, useFestival, useChange, type Festival } from './Festival'

type Season = {
  season:number; day:number; opened:number[]; cards:number[]
  team:Record<number,{count:number;mine:boolean}>
}
const tasks = [
  'Вырежьте по снежинке и украсьте окно',
  'Выберите по песне для новогоднего вечера',
  'Приготовьте вместе тёплый напиток',
  'Расскажите друг другу о лучшем дне года',
  'Придумайте и запишите общее желание',
]
const colors = ['#ff6477','#ffd261','#88ceff','#f2a4ff','#92ffb5']
const toys = ['шар','звёздочка','кристалл','сердце','снежинка']
const shapes = ['●','★','◆','♥','❄']
const reactions = [
  'В этом шаре отражается мой хвост!',
  'А я думал, звёзды живут только на небе!',
  'Смотри, как он ловит свет гирлянды!',
  'Вот теперь и в лесу стало теплее!',
  'Ура! Снежинка, которая не растает!',
]

function progressHint(s:Season, completed:number) {
  const doors = 12-s.opened.length
  const jobs = 3-completed
  const left = []
  if (doors>0) left.push(doors+' '+plural(doors,'окошко','окошка','окошек'))
  if (jobs>0) left.push(jobs+' '+plural(jobs,'задание','задания','заданий'))
  if (!left.length) return 'Получилось! Я уже положил открытку в альбом.'
  const available = s.day-s.opened.length
  const tip = doors>0 && available>0 ? 'Выбери подарок в календаре.'
    : jobs>0 ? 'Выбери дело в разделе «Праздник вдвоём».'
    : 'Следующий подарок откроется завтра.'
  return 'До открытки ещё '+left.join(' и ')+'. '+tip
}

function Present({day,opened,busy,error,hint,won,unwrap,close}:{
  day:number; opened:boolean; busy:boolean; error:boolean; hint:string; won:boolean
  unwrap:()=>void; close:()=>void
}) {
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  const toy=(day-1)%5
  return <dialog ref={dialog} className="winter-present" aria-labelledby="gift-title"
    onCancel={event=>{event.preventDefault(); if (!busy) close()}}>
    <h2 id="gift-title" className="text-xl font-bold text-amber-100">Подарок за {day} декабря</h2>
    <div className="winter-stage" data-open={opened} aria-hidden="true">
      <Fox festive fed={0}/>
      <svg viewBox="0 0 160 148">
        <ellipse cx="80" cy="134" rx="66" ry="8" fill="#081529"/>
        {opened && <g className="winter-prize">
          <circle cx="80" cy="43" r="31" fill={colors[toy]} stroke="#fff4cc" strokeWidth="3"/>
          <text x="80" y="55" fontSize="36" textAnchor="middle" fill="#4a2142">{shapes[toy]}</text>
        </g>}
        <rect x="28" y="81" width="104" height="52" rx="7" fill="#cc3555"/>
        <path fill="#ffcf72" d="M70 81h20v52H70z"/>
        <g className="winter-lid">
          <path d="M80 71C6 22 50 14 80 71C104 13 154 30 80 71" fill="none" stroke="#ffe296" strokeWidth="8"/>
          <rect x="21" y="66" width="118" height="23" rx="5" fill="#ff5c69"/>
          <path fill="#ffe296" d="M69 66h22v23H69z"/>
        </g>
      </svg>
    </div>
    <div role="status" className="space-y-2">
      {opened ? <>
        <p className="font-semibold text-amber-100">На ёлке — {toys[toy]}!</p>
        <p>Искра: «{reactions[toy]}»</p>
        <p className="text-sm text-mist-300">{hint}</p>
      </> : <p>{busy?'Искра развязывает бант…':'Искра: «Я придержу коробку, а ты потяни за ленточку!»'}</p>}
    </div>
    {error && !opened && <p role="alert">Не удалось открыть подарок. Проверь связь и попробуй ещё раз.</p>}
    {!opened && <Button className="w-full" disabled={busy} onClick={unwrap}>Распаковать</Button>}
    {opened && won && <Link className="block p-3 text-accent" to="/album">Открыть открытку →</Link>}
    <Button className="w-full" variant="soft" disabled={busy} onClick={close}>{opened?'К календарю':'Оставить на потом'}</Button>
  </dialog>
}
const rows = [2,3,4,4,5,6,7]
const positions = rows.flatMap((size,row)=>Array.from({length:size},(_,i)=>({
  x:180+(i-(size-1)/2)*(row<3?18:22), y:62+row*21+(i%2)*5
})))
const days = positions.map((_,i)=>i+1)
const key = (id:string)=>['winter',id]
function useWinter(id:string, live=false) {
  return useQuery({queryKey:key(id),queryFn:()=>rpc<Season>('winter_adventure'),refetchInterval:live?15000:false})
}

function Tree({opened,burst=0,slots}:{opened:number[];burst?:number;slots?:number[]}) {
  return <div className="winter-tree" role="img" aria-label={'Искра у ёлки. Украшений на ветках — '+opened.length}>
    <img src="./art/winter-star.svg" alt="" width="360" height="260"/>
    <svg viewBox="0 0 360 260" className="absolute inset-0 w-full">
      {[0,1,2].map(i=><g key={i} transform={'translate(180 '+(78+i*43)+') scale('+(0.43+i*.25)+' 1)'}>
        <path d="M-78 0Q0 41 78 0" fill="none" stroke="#15484c" strokeWidth="2"/>
        {Array.from({length:11},(_,j)=><circle className="winter-light" key={j} cx={(j-5)*15} cy={20*(1-((j-5)/5)**2)}
          fill={j%2?'#ffcd68':'#fff7dd'} r="3" style={{animationDelay:-j*.3+'s'}}/>)}
      </g>)}
      {opened.map(n=>{
        const {x,y}=positions[slots ? slots[n-1]-1 : ((n-1)*13)%31]
        const i=(n-1)%5
        return <g key={n} transform={'translate('+x+' '+y+')'}>
          <circle r="8" fill={colors[i]} stroke="#fff9dd"/>
          <text y="4" textAnchor="middle" fill="#4a2142" fontSize="11">{shapes[i]}</text>
        </g>
      })}
      {days.map(n=><circle key={n} className="winter-snow" cx={n*137%360} cy="-5" r={n%3+0.6} fill="white"
        style={{animationDuration:5+n%6+'s',animationDelay:-n*.81+'s'}}/>)}
      {!!burst && <g key={burst}>{days.map(n=><rect key={n} className="winter-party" x={n*107%350} y="-12" width="5" height="10"
        fill={colors[n%5]} style={{animationDelay:n*.012+'s'}}/>)}</g>}
    </svg>
    <Fox festive fed={0}/>
  </div>
}

function Decorate({id,data,opened,burst}:{id:string;data:Festival;opened:number[];burst:number}) {
  const [editing,edit]=useState(false)
  const [selected,select]=useState(0)
  const [hover,highlight]=useState(0)
  const drag=useRef<{day:number;slot:number;revision:number}|null>(null)
  const ghost=useRef<HTMLSpanElement>(null)
  const moved=useRef(false)
  const change=useChange(id)
  const counts=new Map<string,number>()
  for(const name of Object.values(data.owners)) counts.set(name,(counts.get(name)??0)+1)
  const label=(n:number)=>n+' декабря · '+toys[(n-1)%5]+' · '+(data.owners[n]??'Семья')
  function move(day:number,slot:number,revision:number) {
    if (!day || !slot || change.isPending || data.slots[day-1]===slot) return
    change.mutate({p_action:'move',p_year:data.year,p_day:day,p_slot:slot,p_revision:revision},
      {onSuccess:()=>select(0)})
  }
  function nearest(event:React.PointerEvent<HTMLButtonElement>) {
    const r=event.currentTarget.parentElement!.getBoundingClientRect()
    const x=(event.clientX-r.left)*360/r.width
    const y=(event.clientY-r.top)*260/r.height
    const distances=positions.map(p=>Math.hypot(p.x-x,p.y-y))
    const min=Math.min(...distances)
    return min<20 ? distances.indexOf(min)+1 : 0
  }
  return <>
    <div className={editing?'relative winter-zoom':'relative'}>
      <Tree opened={opened} slots={data.slots} burst={burst}/>
      {editing && <div className="absolute inset-0" role="group" aria-label="Места на ёлке">
        {positions.map(({x,y},i)=>{
          const slot=i+1
          const day=data.slots.indexOf(slot)+1
          const filled=opened.includes(day)
          return <button key={slot} className="winter-spot" style={{left:x/3.6+'%',top:y/2.6+'%'}}
            aria-label={'Место '+slot+(filled?' · '+label(day):' свободно')}
            data-lit={hover===slot || selected===day} disabled={change.isPending}
            onPointerDown={e=>{
              moved.current=false
              if (!filled || !e.isPrimary || e.button!==0) return
              drag.current={day,slot,revision:data.revision}
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={e=>{
              if (!drag.current || !e.isPrimary || !ghost.current) return
              const target=nearest(e)
              highlight(target)
              if (target!==drag.current.slot) moved.current=true
              if (!moved.current) return
              const r=e.currentTarget.parentElement!.getBoundingClientRect()
              const i=(drag.current.day-1)%5
              ghost.current.textContent=shapes[i]
              Object.assign(ghost.current.style,{display:'grid',background:colors[i],
                left:(e.clientX-r.left)+'px',top:(e.clientY-r.top)+'px'})
            }}
            onPointerCancel={()=>{
              if (ghost.current) ghost.current.style.display='none'
              drag.current=null
              highlight(0)
            }}
            onPointerUp={e=>{
              const from=drag.current
              if (!from || !e.isPrimary) return
              const to=nearest(e)
              if (ghost.current) ghost.current.style.display='none'
              drag.current=null
              highlight(0)
              if (to && to!==from.slot) {
                moved.current=true
                move(from.day,to,from.revision)
              }
            }}
            onClick={event=>{
              if (event.detail && moved.current) return
              if(selected) {if(selected===day) select(0); else move(selected,slot,data.revision)}
              else if(filled) select(day)
            }}/>
        })}
        <span className="winter-drag" ref={ghost} aria-hidden="true"/>
      </div>}
    </div>
    {!!opened.length && <div className="space-y-2 px-4 pt-3">
      <Button variant="soft" onClick={()=>{edit(!editing);select(0);change.reset()}} disabled={change.isPending}>
        {editing?'Готово':'Переставить игрушки'}</Button>
      {editing && <>
        <p className="text-sm">Перетащи игрушку на кружок или выбери её и нажми на место. На занятой ветке игрушки поменяются местами.</p>
        <select className="w-full rounded-xl bg-ink-950 p-3" aria-label="Выбери игрушку" value={selected}
          onChange={event=>select(Number(event.target.value))}>
          <option value={0}>Выбери игрушку</option>
          {opened.map(n=><option key={n} value={n}>{label(n)}</option>)}
        </select>
        <p role="status" className="text-sm text-amber-100">{change.isError?'Не удалось сохранить. Проверь расстановку и повтори.':change.isPending?'Сохраняем…':selected?'Выбери новое место на ёлке':change.isSuccess?'Сохранено для всей семьи ✓':''}</p>
      </>}
      <p className="text-sm text-mist-300">Открыли подарки · {Array.from(counts,([name,n])=>name+' — '+n).join(', ')}</p>
    </div>}
  </>
}

export function WinterCards({id}:{id:string}) {
  const winter=useWinter(id)
  const festival=useFestival(id)
  if (winter.isError) return <Button onClick={()=>void winter.refetch()}>Загрузить новогодние открытки ещё раз</Button>
  return <div className="route-album-grid">
    <Medals years={festival.data?.medals??[]}/>
    <Link className="rounded-xl bg-accent-soft p-4 text-accent" to="/winter">Ёлка и письма Деду Морозу →</Link>
    {winter.data?.cards.map(year=><article className="route-postcard" key={year}>
      <Tree opened={days} slots={festival.data?.year===year-1?festival.data.slots:undefined}/>
      <div className="space-y-2 p-4">
        <h2 className="text-xl font-bold text-amber-100">С Новым {year} годом!</h2>
        <p>Мы вместе зажгли огни на ёлке. Пусть в новом году у нас будет ещё больше вечеров друг для друга!</p>
        <p className="text-sm text-mist-300">Семейное приключение · декабрь {year-1}</p>
      </div>
    </article>)}
    {winter.data?.day && !winter.data.cards.includes(winter.data.season+1) ?
      <Link to="/winter" className="rounded-xl bg-accent-soft p-4 text-accent">Открыть 12 окошек и выполнить 3 задания для новогодней открытки →</Link>:null}
  </div>
}

export default function Winter() {
  const {id}=useOutletContext<Profile>()
  const winter=useWinter(id,true)
  const festival=useFestival(id,true)
  const data=festival.data
  const client=useQueryClient()
  const [burst,celebrate]=useState(0)
  const [present,setPresent]=useState<number|null>(null)
  const action=useMutation({
    mutationFn:({season,item}:{season:number;item:number})=>rpc<Season>('winter_adventure',{p_season:season,p_item:item}),
    onMutate:()=>client.cancelQueries({queryKey:key(id)}),
    onSuccess:async data=>{
      await client.cancelQueries({queryKey:key(id)})
      client.setQueryData(key(id),data)
      void client.invalidateQueries({queryKey:['winter-festival',id]})
      celebrate(n=>n+1)
    },
    onError:()=>void winter.refetch(),
  })
  const s=winter.data
  if (!s) return winter.isError?<Button onClick={()=>void winter.refetch()}>Попробовать загрузить ёлку ещё раз</Button>:<Spinner/>
  if (data?.holiday || !s.day) return <section className="space-y-4">
    <Link to="/today" className="inline-flex min-h-11 items-center text-accent">← Сегодня</Link>
    <Link className="ml-3 inline-flex min-h-11 items-center text-amber-100" to="/holidays">Праздники и сюрпризы →</Link>
    {data?.holiday ? <>
      <Greeting year={data.year+1}/>
      <div className="route-postcard mx-auto"><Tree opened={Object.keys(data.owners).map(Number)} slots={data.slots}/></div>
      <Medals years={data.medals}/>
    </>:<Card>Ёлка возвращается 1 декабря. <Link className="text-accent" to="/album">Открыть альбом</Link></Card>}
    {data && <PostOffice id={id} data={data}/>}
    {festival.isError && <Button onClick={()=>void festival.refetch()}>Загрузить праздник ещё раз</Button>}
  </section>
  const completed=Object.values(s.team).filter(t=>t.count>=2).length
  const won=s.cards.includes(s.season+1)
  const hint=progressHint(s,completed)
  const mark=(item:number)=>action.mutate({item,season:s.season})
  const last=action.isSuccess && action.variables.item
  return <section className="space-y-4">
    {present!==null && <Present day={present} opened={s.opened.includes(present)} busy={action.isPending}
      error={action.isError} hint={hint} won={won} unwrap={()=>mark(present)} close={()=>setPresent(null)}/>}
    <Link to="/today" className="inline-flex min-h-11 items-center text-accent">← Сегодня</Link>
    <Link className="ml-3 inline-flex min-h-11 items-center text-amber-100" to="/holidays">Праздники и сюрпризы →</Link>
    <div className="grid items-start gap-4 md:grid-cols-2">
      <div className="route-postcard">
        {data?.december ? <Decorate id={id} data={data} opened={s.opened} burst={burst}/> : <Tree opened={s.opened} burst={burst}/>}
        <div className="space-y-2 p-4">
          <h1 className="text-2xl font-bold text-amber-100">Ёлка нашей семьи</h1>
          {data?.december && <Chimes deadline={data.deadline} year={data.year} onMidnight={()=>{
            void festival.refetch()
            void winter.refetch()
          }}/>}
          <div className="rounded-xl bg-white/5 p-3" aria-live="polite">
            <h2 className="font-semibold">Цель декабря · открытка {s.season+1}</h2>
            <p>Окошки · {Math.min(12,s.opened.length)} из 12 {s.opened.length>=12?'✓':''}</p>
            <p>Задания · {Math.min(3,completed)} из 3 {completed>=3?'✓':''}</p>
            <p className="mt-2 text-sm text-amber-100">Искра: «{hint}»</p>
            {won && <Link className="inline-flex min-h-11 items-center text-accent" to="/album">Открытка готова! В альбом →</Link>}
          </div>
        </div>
      </div>
      <Card className="space-y-3">
        <h2 className="text-xl font-bold">Календарь ожидания</h2>
        <p className="text-sm text-mist-300">Сегодня {s.day} декабря. Выбери подарок и нажми «Распаковать». Игрушка появится на общей ёлке.</p>
        <p className="text-sm text-amber-100">{s.opened.length===31?'Все подарки открыты!':s.day===s.opened.length?'Все доступные подарки открыты. Загляни завтра!':'Можно открыть сегодня · '+(s.day-s.opened.length)}</p>
        <div className="grid grid-cols-6 gap-1">
          {days.map(n=>{
            const open=s.opened.includes(n)
            const ready=n<=s.day && !open
            return <button key={n} className="winter-day" data-ready={ready} data-open={open} aria-current={n===s.day?'date':undefined}
              aria-label={n+' декабря, '+(open?toys[(n-1)%5]:ready?'открыть подарок':'ещё закрыто')}
              disabled={!ready || action.isPending} onClick={()=>{action.reset();setPresent(n)}}>
              {n}<span aria-hidden="true" style={{color:colors[(n-1)%5]}}>{open?shapes[(n-1)%5]:ready?'🎁':'·'}</span>
            </button>
          })}
        </div>
        <p role="status" className="text-sm text-amber-100">{last && last<=31?'На ёлке — '+toys[(last-1)%5]+'!':'На ветках · '+s.opened.length+' из 31'}</p>
      </Card>
    </div>
    {festival.isError && <Button onClick={()=>void festival.refetch()}>Загрузить письма и расстановку ещё раз</Button>}
    {data && <PostOffice id={id} data={data}/>}
    {action.isError && action.variables.item>31 && <p role="alert">Не удалось сохранить отметку. Проверь дату и связь, затем попробуй ещё раз.</p>}
    <Card className="space-y-3">
      <h2 className="text-xl font-bold">Праздник вдвоём</h2>
      <p className="text-sm text-mist-300">Сделайте дело вместе. Каждый нажимает «Я участвовал» в своём профиле. Две отметки засчитывают задание семье. Отметку нельзя отменить. Монеты не тратятся.</p>
      {tasks.map((title,i)=>{
        const t=s.team[32+i]
        return <div key={title} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div><h3 className="font-medium">{title}</h3>
            <p className="text-sm text-mist-300" aria-live="polite">{t?.count>=2?'✓ Выполнено вместе':t?'Ждём второго участника':'Нужны двое'} · {t?.count??0}</p>
          </div>
          {t?.mine?<span className={last===32+i ? "text-accent winter-cheer" : "text-accent"}>{last===32+i && '🎉 '}Твоя отметка есть ✓</span>:<Button disabled={action.isPending} onClick={()=>mark(32+i)}>Я участвовал</Button>}
          {last===32+i && <div role="status" className="winter-reply">
            <Fox festive fed={0}/>
            <p>{t?.count>=2?'Искра: «Вместе справились! '+hint+'»':'Искра: «Лапу даю! Теперь попроси напарника отметить участие в своём профиле.»'}</p>
          </div>}
        </div>
      })}
    </Card>
    {won && <Link className="inline-flex min-h-11 items-center text-accent" to="/album">Посмотреть новогоднюю открытку →</Link>}
  </section>
}
