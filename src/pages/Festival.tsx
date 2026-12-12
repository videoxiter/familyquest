import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card } from '../components/ui'
import { rpc } from '../lib/api'
import { plural } from '../lib/format'

const papers={snow:'❄️ Снег',berry:'🍒 Рябина',pine:'🌲 Хвоя'}
type Letter={id:string;name:string;year:number;paper:keyof typeof papers;wish:string;reply:string|null}
export type Festival={
  year:number;december:boolean;holiday:boolean;admin:boolean;remaining:number
  slots:number[];revision:number;owners:Record<number,string>;medals:number[];letters:Letter[]
}
type Change={p_year:number} & (
  {p_action:'move';p_day:number;p_slot:number;p_revision:number} |
  {p_action:'wish';p_text:string;p_paper:string} |
  {p_action:'reply';p_text:string;p_author:string}
)
const festivalKey=(id:string)=>['winter-festival',id]
async function request(change?:Change) {
  const result=await rpc<Festival>('winter_festival',change)
  return {...result,deadline:Date.now()+result.remaining}
}
export function useFestival(id:string,live=false) {
  return useQuery({queryKey:festivalKey(id),queryFn:()=>request(),refetchInterval:live?15000:false})
}
export function useChange(id:string) {
  const client=useQueryClient()
  const queryKey=festivalKey(id)
  return useMutation({
    mutationFn:(change:Change)=>request(change),
    onMutate:()=>client.cancelQueries({queryKey}),
    onSuccess:async result=>{
      await client.cancelQueries({queryKey})
      client.setQueryData(queryKey,result)
    },
    onSettled:()=>client.invalidateQueries({queryKey})
  })
}

export function Chimes({deadline,year,onMidnight}:{deadline:number;year:number;onMidnight:()=>void}) {
  const [now,setNow]=useState(Date.now)
  const fired=useRef(false)
  const left=Math.max(0,Math.ceil((deadline-now)/1000))
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[])
  useEffect(()=>{
    if(!left && !fired.current){
      fired.current=true
      onMidnight()
    }
  },[left,onMidnight])
  const days=Math.floor(left/86400)
  const time=[Math.floor(left/3600)%24,Math.floor(left/60)%60,left%60].map(n=>String(n).padStart(2,'0')).join(':')
  return left ? <div className="winter-clock">
    <span>До {year+1} года · время семьи</span>
    <strong role="timer">{days>0 && days+' '+plural(days,'день','дня','дней')+' '}{time}</strong>
  </div> : <Greeting year={year+1}/>
}

export function Greeting({year}:{year:number}) {
  const [show,replay]=useState(0)
  return <section className="winter-salute">
    <div key={show} aria-hidden="true">{[0,1,2,3].map(n=><i key={n}/>)}</div>
    <h1 className="text-2xl font-bold text-amber-100">С Новым {year} годом!</h1>
    <p>Искра: «Спасибо, что согрели мой лес огоньками. Пусть в новом году у нас будет ещё больше времени друг для друга!»</p>
    <Button variant="soft" onClick={()=>replay(n=>n+1)}>Ещё салют</Button>
  </section>
}

export function Medals({years}:{years:number[]}) {
  return <>{years.map(year=><div key={year} className="winter-medal">
    <span aria-hidden="true">✦</span>
    <div><h3 className="font-bold text-amber-100">Огонёк семьи · {year}</h3>
      <p className="text-sm">Памятная медаль за участие в декабрьском приключении {year-1} года</p>
    </div>
  </div>)}</>
}

function Write({id,year,letter}:{id:string;year:number;letter?:Letter}) {
  const [text,setText]=useState('')
  const [paper,setPaper]=useState('snow')
  const change=useChange(id)
  return <form className="space-y-3" onSubmit={event=>{
    event.preventDefault()
    if (!text.trim() || change.isPending) return
    const base={p_year:year,p_text:text.trim()}
    change.mutate(letter?{...base,p_action:'reply',p_author:letter.id}:{...base,p_action:'wish',p_paper:paper})
  }}>
    {!letter && <div className="flex flex-wrap gap-2">{Object.entries(papers).map(([code,name])=>
      <button key={code} type="button" className="rounded-xl border border-white/15 px-3 py-2 aria-pressed:bg-teal-800"
        aria-pressed={paper===code} onClick={()=>setPaper(code)}>{name}</button>)}</div>}
    <label className="winter-paper" data-paper={letter?.paper??paper}>
      <strong>{letter?'Ответ от Деда Мороза':'Дорогой Дед Мороз!'}</strong>
      <textarea className="mt-2 block w-full resize-y rounded-xl bg-white/70 p-3 text-base" rows={4} maxLength={600}
        value={text} onChange={event=>setText(event.target.value)} required
        placeholder={letter?'Напиши поздравление для ребёнка…':'Расскажи о заветном желании…'}/>
      <small>{text.length} / 600</small>
    </label>
    <p className="text-sm text-mist-300">{letter?'Ребёнок сразу увидит ответ. Изменить его нельзя.':'Письмо увидят только ты и администраторы семьи. За декабрь можно отправить одно письмо. Проверь текст перед отправкой.'}</p>
    {change.isError && <p role="alert">Не удалось отправить. Проверь соединение и обнови страницу.</p>}
    <Button disabled={!text.trim() || change.isPending}>{change.isPending?'Отправляем…':letter?'Отправить ответ':'Отправить письмо'}</Button>
  </form>
}

export function PostOffice({id,data}:{id:string;data:Festival}) {
  const own=data.letters.some(letter=>letter.year===data.year)
  return <Card className="space-y-3">
    <h2 className="text-xl font-bold">✉ Письмо Деду Морозу</h2>
    {data.admin && <p className="text-sm text-mist-300">Родительский раздел. Ответьте от имени Деда Мороза до 7 января включительно. У каждого письма один общий ответ.</p>}
    {!own && (data.admin ? <p>Новых писем пока нет.</p>:data.december ? <Write key={data.year} id={id} year={data.year}/>:
      <p>Написать новое письмо можно с 1 декабря.</p>)}
    {data.letters.map(letter=><article key={letter.year+letter.id} className="space-y-3">
      <div className="winter-paper" data-paper={letter.paper}>
        <strong>{data.admin?letter.name:'Письмо отправлено'} · декабрь {letter.year} · {papers[letter.paper]}</strong>
        <p className="mt-2 whitespace-pre-wrap">Дорогой Дед Мороз!{ '\n' }{letter.wish}</p>
      </div>
      {letter.reply ? <div className="rounded-xl bg-teal-950 p-4">
        <strong className="text-amber-100">Ответ Деда Мороза</strong>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{letter.reply}</p>
      </div>:letter.year===data.year && (data.december || data.holiday) ?
        data.admin ? <Write id={id} year={data.year} letter={letter}/>:<p>Письмо в пути. Ответ появится здесь.</p>
        :<p>Приём ответов завершён.</p>}
    </article>)}
    <Link to="/album" className="inline-flex min-h-11 items-center text-accent">Открыть альбом →</Link>
  </Card>
}
