import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { plural } from '../lib/format'
import { rpc } from '../lib/api'
import type { Profile } from '../lib/types'
import { Fox } from '../components/Adventure'
import { Button, Card, Spinner } from '../components/ui'
import './winter.css'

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
const rows = [2,3,4,4,5,6,7]
const positions = rows.flatMap((size,row)=>Array.from({length:size},(_,i)=>({
  x:180+(i-(size-1)/2)*(row<3?18:22), y:62+row*21+(i%2)*5
})))
const days = positions.map((_,i)=>i+1)
const key = (id:string)=>['winter',id]
function useWinter(id:string, live=false) {
  return useQuery({queryKey:key(id),queryFn:()=>rpc<Season>('winter_adventure'),refetchInterval:live?15000:false})
}

function Tree({opened,burst=0}:{opened:number[];burst?:number}) {
  return <div className="winter-tree" role="img" aria-label={'Искра у ёлки. Украшений на ветках — '+opened.length}>
    <img src="./art/winter-star.svg" alt="" width="360" height="260"/>
    <svg viewBox="0 0 360 260" className="absolute inset-0 w-full">
      {[0,1,2].map(i=><g key={i} transform={'translate(180 '+(78+i*43)+') scale('+(0.43+i*.25)+' 1)'}>
        <path d="M-78 0Q0 41 78 0" fill="none" stroke="#15484c" strokeWidth="2"/>
        {Array.from({length:11},(_,j)=><circle className="winter-light" key={j} cx={(j-5)*15} cy={20*(1-((j-5)/5)**2)}
          fill={j%2?'#ffcd68':'#fff7dd'} r="3" style={{animationDelay:-j*.3+'s'}}/>)}
      </g>)}
      {opened.map(n=>{
        const {x,y}=positions[((n-1)*13)%31]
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

export function WinterCards({id}:{id:string}) {
  const winter=useWinter(id)
  if (winter.isError) return <Button onClick={()=>void winter.refetch()}>Загрузить новогодние открытки ещё раз</Button>
  return <div className="route-album-grid">
    {winter.data?.cards.map(year=><article className="route-postcard" key={year}>
      <Tree opened={days}/>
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
  const client=useQueryClient()
  const [burst,celebrate]=useState(0)
  const action=useMutation({
    mutationFn:({season,item}:{season:number;item:number})=>rpc<Season>('winter_adventure',{p_season:season,p_item:item}),
    onMutate:()=>client.cancelQueries({queryKey:key(id)}),
    onSuccess:async data=>{
      await client.cancelQueries({queryKey:key(id)})
      client.setQueryData(key(id),data)
      celebrate(n=>n+1)
    },
    onError:()=>void winter.refetch(),
  })
  const s=winter.data
  if (!s) return winter.isError?<Button onClick={()=>void winter.refetch()}>Попробовать загрузить ёлку ещё раз</Button>:<Spinner/>
  if (!s.day) return <Card>Ёлка возвращается 1 декабря. <Link className="text-accent" to="/album">Открыть альбом</Link></Card>
  const completed=Object.values(s.team).filter(t=>t.count>=2).length
  const won=s.cards.includes(s.season+1)
  const mark=(item:number)=>action.mutate({item,season:s.season})
  const last=action.isSuccess && action.variables.item
  return <section className="space-y-4">
    <Link to="/today" className="inline-flex min-h-11 items-center text-accent">← Сегодня</Link>
    <div className="grid items-start gap-4 md:grid-cols-2">
      <div className="route-postcard">
        <Tree opened={s.opened} burst={burst}/>
        <div className="space-y-2 p-4">
          <h1 className="text-2xl font-bold text-amber-100">Ёлка нашей семьи</h1>
          <p>До Нового года · {32-s.day} {plural(32-s.day,'день','дня','дней')}</p>
          <div className="rounded-xl bg-white/5 p-3" aria-live="polite">
            <h2 className="font-semibold">Цель декабря · открытка {s.season+1}</h2>
            <p>Окошки · {Math.min(12,s.opened.length)} из 12 {s.opened.length>=12?'✓':''}</p>
            <p>Задания · {Math.min(3,completed)} из 3 {completed>=3?'✓':''}</p>
            {won && <Link className="inline-flex min-h-11 items-center text-accent" to="/album">Открытка готова! В альбом →</Link>}
          </div>
        </div>
      </div>
      <Card className="space-y-3">
        <h2 className="text-xl font-bold">Календарь ожидания</h2>
        <p className="text-sm text-mist-300">Сегодня {s.day} декабря. Нажми на подарок за сегодня или пропущенный день. Игрушка появится на общей ёлке.</p>
        <div className="grid grid-cols-6 gap-1">
          {days.map(n=>{
            const open=s.opened.includes(n)
            const ready=n<=s.day && !open
            return <button key={n} className="winter-day" data-ready={ready} data-open={open} aria-current={n===s.day?'date':undefined}
              aria-label={n+' декабря, '+(open?toys[(n-1)%5]:ready?'открыть подарок':'ещё закрыто')}
              disabled={!ready || action.isPending} onClick={()=>mark(n)}>
              {n}<span aria-hidden="true" style={{color:colors[(n-1)%5]}}>{open?shapes[(n-1)%5]:ready?'🎁':'·'}</span>
            </button>
          })}
        </div>
        <p role="status" className="text-sm text-amber-100">{last && last<=31?'На ёлке — '+toys[(last-1)%5]+'!':'На ветках · '+s.opened.length+' из 31'}</p>
      </Card>
    </div>
    {action.isError && <p role="alert">Не удалось сохранить отметку. Проверь дату и связь, затем попробуй ещё раз.</p>}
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
        </div>
      })}
    </Card>
    {won && <Link className="inline-flex min-h-11 items-center text-accent" to="/album">Посмотреть новогоднюю открытку →</Link>}
  </section>
}
