import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Animal, usePal, type Kind } from '../components/Animal'
import { Button, Card, Spinner } from '../components/ui'
import { rpc } from '../lib/api'
import type { Profile } from '../lib/types'
import './holidays.css'

const wraps={mint:'Мята',ruby:'Рябина',gold:'Золото'}
type Wrap=keyof typeof wraps
type Gift={year:number;wrap:Wrap;text:string}
type Book={
  today:string;year:number;admin:boolean;count:number;drawn:boolean;joined:boolean;target:string|null;sent:boolean
  dates:{id:string;title:string;day:string}[];birthdays:{name:string;day:string}[]
  gifts:Gift[];summary:{total:number;mine:number;days:number;thanks:number;photos:number}
}
type Command={p_action:'join'|'leave'|'draw'}|{p_action:'send';p_text:string;p_wrap:Wrap}
  |{p_action:'add';p_text:string;p_day:string}|{p_action:'remove';p_id:string}
type Props={data:Book;send:(args:Command)=>void;busy:boolean}
const field='w-full rounded-xl bg-ink-950 p-3 text-base'
const pretty=(date:string)=>date.split('-').reverse().join('.')

function PresentBox({wrap,open=false}:{wrap:Wrap;open?:boolean}){
  return <div data-wrap={wrap} data-open={open} className="magic-box" aria-hidden="true">
    <i>✦</i><div/><span><b>∞</b></span>
  </div>
}
function Surprise({gift}:{gift:Gift}){
  const [open,reveal]=useState(false)
  return <div className="rounded-2xl bg-ink-950 p-4 text-center">
    <h3 className="font-bold text-amber-100">Под ёлкой · {gift.year}</h3>
    <PresentBox wrap={gift.wrap} open={open}/>
    {open?<p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{gift.text}</p>:
      <Button onClick={()=>reveal(true)}>Развернуть сюрприз</Button>}
  </div>
}

function Workshop({data,send,busy}:Props){
  const [paper,wrap]=useState<Wrap>('mint')
  const [message,write]=useState('')
  const [confirm,ask]=useState(false)
  return <Card className="space-y-3">
    <h2 className="text-xl font-bold">Тайный Дед Мороз</h2>
    <p>Участников · {data.count}</p>
    <p className="text-sm text-mist-300">Подарок — личное послание. При двух участниках каждый сможет догадаться, кто его отправил.</p>
    {!data.drawn?<>
      <p>Каждый желающий вступает со своего профиля. Дождитесь всех перед жеребьёвкой. Потребуются хотя бы двое.</p>
      <Button disabled={busy} onClick={()=>send({p_action:data.joined?'leave':'join'})}>{data.joined?'Выйти из жеребьёвки':'Участвовать'}</Button>
      {data.admin && data.count>=2 && <div className="space-y-2">
        {confirm?<><p>Все желающие присоединились? Состав зафиксируется до конца сезона. Повторить розыгрыш нельзя.</p>
          <Button disabled={busy} onClick={()=>send({p_action:'draw'})}>Да, распределить пары</Button>
          <Button variant="ghost" onClick={()=>ask(false)}>Подождать</Button></>:
          <Button variant="soft" disabled={busy} onClick={()=>ask(true)}>Провести жеребьёвку</Button>}
      </div>}
    </>:!data.target?<p>Жеребьёвка завершена. В следующий раз можно присоединиться в декабре.</p>:
      <details className="rounded-xl bg-white/5 p-3">
        <summary className="cursor-pointer py-2 font-semibold">Мой тайный адресат</summary>
        <div className="space-y-3">
          <h3 className="text-xl text-amber-100">{data.target}</h3>
          {data.sent?<p>✓ Сюрприз упакован. Получатель сможет открыть его 1 января.</p>:<>
            <h3 className="font-semibold">Мастерская подарков</h3>
            <PresentBox wrap={paper}/>
            <div className="flex flex-wrap justify-center gap-2">{(Object.keys(wraps) as Wrap[]).map(k=>
              <Button key={k} variant={paper===k?'primary':'soft'} aria-pressed={paper===k} onClick={()=>wrap(k)}>{wraps[k]}</Button>)}</div>
            <textarea aria-label="Тайное поздравление" className={field} rows={4} maxLength={400} value={message}
              placeholder="Придумай пожелание или подскажи, где искать настоящий подарок…" onChange={e=>write(e.target.value)}/>
            <p className="text-sm text-mist-300">Проверь текст. После упаковки его нельзя изменить. Имя дарителя останется скрытым.</p>
            <Button disabled={!message.trim()||busy} onClick={()=>send({p_action:'send',p_wrap:paper,p_text:message.trim()})}>Упаковать под ёлку</Button>
          </>}
        </div>
      </details>}
  </Card>
}

function StoryArt({scene,kind,mine}:{scene:number;kind:Kind;mine:number}){
  if(scene===0||scene===2)return <Animal kind={kind} done={mine}/>
  if(scene===5)return <img src="./art/fox-cabin.svg" alt="" className="mx-auto my-3 h-[132px] rounded-xl"/>
  return <svg className="mx-auto my-3 h-[132px]" viewBox="0 0 200 140" aria-hidden="true">
    {scene===1?<g>
      <path d="M75 26H32Q34 80 82 73M125 26H168Q166 80 118 73" fill="none" stroke="#ffd681" strokeWidth="9"/>
      <path d="M58 14H142Q140 76 108 88V109H134V123H66V109H92V88Q60 76 58 14" fill="#ffb942"/>
      <path d="M100 23L108 42L127 43L112 56L116 74L100 64L84 74L88 56L73 43L92 42Z" fill="#fff3c1"/>
    </g>:scene===3?<g>
      <rect x="37" y="23" width="126" height="100" rx="14" fill="#fff4dd"/>
      <path d="M37 51V36Q37 23 50 23H150Q163 23 163 36V51Z" fill="#e45461"/>
      <path d="M70 13V34M130 13V34" stroke="white" strokeWidth="10" strokeLinecap="round"/>
      <path d="M72 83L94 101L132 65" fill="none" stroke="#159a81" strokeWidth="12" strokeLinecap="round"/>
    </g>:<g>
      {scene===4 && <path d="M24 28H176V123H24ZM24 28L100 92L176 28" stroke="#ffc97a" strokeWidth="6" fill="#f3a544"/>}
      <path d="M100 109C-4 50 69 1 100 44C131 1 204 50 100 109" fill="#f75c76" stroke="#ffedc8" strokeWidth="5"/>
    </g>}
  </svg>
}
function YearStory({data,kind}:{data:Book;kind:Kind}){
  const [scene,go]=useState(0)
  const [running,play]=useState(false)
  const a=data.summary
  const story=[
    ['Наша семья',data.year,'Открываем книгу воспоминаний. Вот что сохранилось в FamilyQuest.'],
    ['Вместе справились',a.total,'Столько дел семья завершила в этом году. Считаем одобренные задания.'],
    ['Мой вклад',a.mine,'Столько одобренных дел на твоём счету.'],
    ['Дни с делами',a.days,'Дни, когда кто-то из семьи завершал дела.'],
    ['Добрые слова',a.thanks,'Столько раз вы благодарили друг друга в ленте.'],
    ['Домик Искры',a.photos,'Столько снимков появилось в семейной летописи.'],
    ['До новых приключений!','♥','Помнишь самый весёлый день? Расскажи о нём близким.'],
  ]
  const end=scene===story.length-1
  useEffect(()=>{
    if(!running||end)return
    const t=setTimeout(()=>go(n=>n+1),5000)
    return ()=>clearTimeout(t)
  },[scene,running,end])
  return <div className="magic-story">
    <h2 className="text-xl font-semibold">Наш {data.year} год</h2>
    <div key={scene} className="magic-page">
      <StoryArt scene={scene} kind={kind} mine={a.mine}/>
      <h3>{story[scene][0]}</h3><strong>{story[scene][1]}</strong>
      <p>{story[scene][2]}</p>
    </div>
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button variant="soft" disabled={!scene} onClick={()=>{go(scene-1);play(false)}}>Назад</Button>
      <Button onClick={()=>{if(end)go(0);play(end||!running)}}>{end?'Сначала':running?'Пауза':'Смотреть'}</Button>
      <Button variant="soft" disabled={end} onClick={()=>{go(scene+1);play(false)}}>Дальше</Button>
    </div>
    <p className="mt-2 text-sm">{scene+1} / {story.length} · По данным приложения</p>
  </div>
}
const quiz=[
  ['В какой комнате Искра спит зимой?','В домике у камина','На космодроме','На ветке',0],
  ['Что можно сделать с уже открытой игрушкой?','Продать','Переставить на ёлке','Обменять на монеты',1],
  ['Сколько окошек в декабрьском календаре?','30','28','31',2],
  ['Что растёт вниз головой зимой?','Сосулька','Ёлка','Снеговик',0],
  ['Сколько участников нужно для парного дела?','Один','Двое','Пятеро',1],
] as const
function WinterGames(){
  const [index,show]=useState(0)
  const [score,add]=useState(0)
  const [snow,roll]=useState(0)
  const [answer,pick]=useState<number|null>(null)
  const q=quiz[index]
  return <Card className="space-y-3">
    <h2 className="text-xl font-bold">Зимние каникулы</h2>
    <p>Передавайте телефон по кругу. У каждого игрока один вопрос.</p>
    {q?<><h3 className="font-semibold">{index+1}. {q[0]}</h3>
      <div className="flex flex-wrap gap-2">{[q[1],q[2],q[3]].map((title,i)=>
        <Button key={title} variant="soft" disabled={answer!==null} onClick={()=>{pick(i);if(i===q[4])add(score+1)}}>{title}</Button>)}</div>
      {answer!==null && <><p role="status">{answer===q[4]?'Верно!':'Правильный ответ — '+q[q[4]+1]}</p>
        <Button onClick={()=>{show(index+1);pick(null)}}>{index===quiz.length-1?'Показать результат':'Следующий вопрос'}</Button></>}
    </>:<><p>Семейный результат · {score} из {quiz.length}</p><Button onClick={()=>{show(0);add(0)}}>Играть ещё</Button></>}
    <div className="magic-snow">
      <h3 className="font-semibold">{snow===5?'Снеговик готов!':'Слепим снеговика · '+snow+' из 5'}</h3>
      <svg viewBox="0 0 160 160" aria-label="Снеговик" role="img">
        <ellipse cx="80" cy="145" rx="68" ry="9" fill="#9ad5ef"/>
        {[40,30,22].map((r,i)=>snow>i && <circle key={i} cx="80" cy={[112,70,33][i]} r={r} fill="#f3fbff" stroke="#abd3e9" strokeWidth="3"/>)}
        {snow>=3 && <g fill="#283454"><circle cx="72" cy="30" r="3"/><circle cx="88" cy="30" r="3"/><path fill="#f27935" d="M79 34L100 39L79 41Z"/></g>}
        {snow>=4 && <path d="M57 53H104L103 64H94L102 89H90L82 64H57Z" fill="#ec4666"/>}
        {snow>=5 && <path d="M53 22V15H64V1H96V15H107V22Z" fill="#25304b"/>}
      </svg>
      <Button variant="soft" onClick={()=>roll((snow+1)%6)}>{['Скатать первый ком','Добавить второй ком','Сделать голову','Повязать шарф','Надеть шляпу','Слепить заново'][snow]}</Button>
    </div>
  </Card>
}

const seasons=[
  ['01-01','Новогоднее утро'],['01-07','Рождество'],['02-14','День добрых пожеланий'],['03-08','8 Марта'],
  ['04-12','День космонавтики'],['06-01','День защиты детей'],['07-08','День семьи, любви и верности'],
  ['09-01','День знаний'],['12-01','Открытие зимнего лагеря'],['12-31','Новогодний вечер'],
]
function Celebrations({data,send,busy}:Props){
  const [title,name]=useState('')
  const [date,choose]=useState('')
  const [candles,blow]=useState(false)
  const now=data.today.slice(5)
  const year=Number(data.today.slice(0,4))
  const dates=[...seasons.map(([day,title])=>({day,title,id:'',birthday:false})),
    ...data.birthdays.map(b=>({day:b.day,title:'День рождения · '+b.name,id:'',birthday:true})),
    ...data.dates.map(a=>({...a,birthday:false}))].map(a=>{
      let y=year+Number(a.day<now)
      if(a.day==='02-29')while(new Date(Date.UTC(y,1,29)).getUTCMonth()!==1)y++
      return {...a,date:y+'-'+a.day}
    }).sort((a,b)=>a.date.localeCompare(b.date))
  const birthdays=dates.filter(a=>a.birthday && a.date===data.today)
  return <Card className="space-y-3">
    <h2 className="text-xl font-bold">Наши праздники</h2>
    <p className="text-sm text-mist-300">Дни рождения берутся из профилей. Для семейных дат сохраняются только число и месяц.</p>
    {!!birthdays.length && <div className="magic-story">
      <p>{birthdays.map(d=>d.title).join(' · ')}</p>
      <div className="magic-cake" data-out={candles}><i/><i/><i/></div>
      {candles?<p role="status">С днём рождения! Пусть сбудется твоё желание!</p>:<Button onClick={()=>blow(true)}>Задуть свечи</Button>}
    </div>}
    {dates.map((d,i)=><div key={i} className="flex flex-wrap items-center justify-between gap-1 border-t border-white/10 pt-2">
      <span className="[overflow-wrap:anywhere]">{d.title}</span>
      <span className="text-sm text-amber-100">{d.date===data.today?'Сегодня!':pretty(d.date)}</span>
      {d.id && data.admin && <Button variant="ghost" disabled={busy} onClick={()=>{
        if(window.confirm('Убрать «'+d.title+'» из ежегодных праздников?'))send({p_action:'remove',p_id:d.id})
      }}>Убрать</Button>}
    </div>)}
    {data.admin && <form className="space-y-2" onSubmit={e=>{e.preventDefault();send({p_action:'add',p_day:date,p_text:title.trim()})}}>
      <label className="block">Новая семейная дата<input className={field} maxLength={60} value={title} onChange={e=>name(e.target.value)} placeholder="Например, годовщина свадьбы"/></label>
      <label className="block min-w-0">Повторять каждый год в этот день<input className={field+' min-w-0 max-w-full'} type="date" value={date} onChange={e=>choose(e.target.value)}/></label>
      <Button disabled={busy||!date||!title.trim()}>Добавить праздник</Button>
    </form>}
  </Card>
}

export default function Holidays(){
  const {id}=useOutletContext<Profile>()
  const pal=usePal(id).data
  const kind=pal && pal.species!=='none'?pal.species:'rabbit'
  const client=useQueryClient()
  const key=['holiday-book',id]
  const read=useQuery({queryKey:key,queryFn:()=>rpc<Book>('holiday_book'),refetchInterval:30000})
  const data=read.data
  const change=useMutation({
    mutationFn:(args:Command)=>rpc<Book>('holiday_book',{...args,p_year:data?.year}),
    onSuccess:async book=>{
      await client.cancelQueries({queryKey:key})
      client.setQueryData(key,book)
    },
    onError:()=>void read.refetch(),
  })
  if(!data)return read.isError?<Button onClick={()=>void read.refetch()}>Загрузить праздники ещё раз</Button>:<Spinner/>
  const winter=['12','01'].includes(data.today.slice(5,7))
  const props={data,send:change.mutate,busy:change.isPending}
  return <section className="space-y-4">
    <Link className="inline-flex min-h-11 items-center text-accent" to="/today">← Сегодня</Link>
    <h1 className="text-2xl font-bold">Праздники семьи</h1>
    {winter && <Link className="inline-flex min-h-11 items-center text-accent" to="/winter">🎄 К ёлке Искры →</Link>}
    {change.isError && <p role="alert" className="sticky top-20 z-10 rounded-xl bg-rose-950 p-3">Не удалось сохранить. Проверь связь и условия участия.</p>}
    {change.isSuccess && change.variables.p_action==='add' && <p role="status">Дата добавлена в календарь праздников.</p>}
    <div className="grid items-start gap-4 md:grid-cols-2">
      <div className="space-y-4">
        {data.today.slice(5,7)==='12' && <Workshop {...props}/>}
        {data.today.slice(5,7)==='01' && <div className="magic-story"><h2 className="text-xl font-bold">Новогоднее утро</h2>
          <Animal kind={kind} done={data.summary.mine}/><p>С Новым годом! Давайте начнём его с добрых слов. Скажите каждому за столом, за что вы ему благодарны.</p></div>}
        {data.gifts.map(g=><Surprise gift={g} key={g.year}/>)}
        <YearStory data={data} kind={kind} key={data.year}/>
        {winter && <WinterGames/>}
      </div>
      <Celebrations {...props}/>
    </div>
  </section>
}
