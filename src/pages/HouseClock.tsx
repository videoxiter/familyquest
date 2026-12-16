import {useEffect,useState} from 'react'
import {useQuery,useQueryClient,useMutation} from '@tanstack/react-query'
import {Button} from '../components/ui'
import {rpc} from '../lib/api'
import {rooms,activities} from '../lib/homeWorld'
import {gatherings} from '../lib/homeLife'
import {builds,type Broadcast,type EventKind,type HouseEvent,commands} from '../lib/homeClock'
import {cues} from '../lib/land'

export type Shared={sync:Broadcast;send:(kind:EventKind,place:number,actor:number,action?:number)=>void}
async function request(args?:Record<string,unknown>){
  const before=performance.now()
  const res=await rpc<Broadcast>('shared_home',args)
  if(!res?.events?.length)throw Error('Дом временно недоступен')
  // Сервер оставляет старый номер парной сцены для уже открытых вкладок предыдущего выпуска.
  for(const event of res.events)if(event.plan)event.action=event.plan.job
  return {...res,base:(before+performance.now())/2}
}
export function useHouseClock(id:string,big:boolean,timezone:string){
  const [privateView,local]=useState(false)
  const client=useQueryClient(),key=['shared-home',id]
  const enabled=big&&!privateView
  const clock=useQuery({queryKey:key,enabled,queryFn:()=>request(),refetchInterval:4000,refetchOnWindowFocus:'always',retry:false,gcTime:0})
  const [error,warn]=useState('')
  const [expanded,expand]=useState(false)
  type Hour={at:number;total:number;together:number;walks:number;sleep:number}
  const recap=useQuery({queryKey:['home-recap',id],enabled:enabled&&expanded,
    queryFn:()=>rpc<Hour[]>('home_recap'),refetchInterval:60000})
  const command=useMutation({
    mutationFn:request,
    onSuccess:async data=>{
      await client.cancelQueries({queryKey:key})
      client.setQueryData<Broadcast>(key,old=>old&&old.now>data.now?old:data)
      warn('')
    },
    onError:()=>{warn('Не удалось передать команду. Проверь текущую сцену и повтори.');void clock.refetch()}
  })
  const sync=enabled?clock.data:undefined
  const event=sync?.events[0]
  useEffect(()=>{
    if(!sync?.layouts)return
    const layouts=client.getQueryData<Record<number,{revision:number}>>(['home-layout',id])
    if(layouts&&Object.entries(sync.layouts).some(([z,v])=>layouts[+z]?.revision!==v)){
      void client.invalidateQueries({queryKey:['home-layout',id]})
    }
  },[sync,id,client])
  const shared:Shared|undefined=sync&&event?{sync,send:(kind,place,actor,action=0)=>{
    if(command.isPending)return
    command.mutate({p_since:event.at,p_kind:kind,p_place:place,p_actor:actor,p_action:action})
  }}:undefined
  const time=new Intl.DateTimeFormat('ru-RU',{timeZone:timezone,hour:'2-digit',minute:'2-digit',second:'2-digit'})
  const describe=(e:HouseEvent)=>(e.plan?.nature==='park'?'Участок':rooms[e.place])+' · '+(e.plan?.nature?cues[e.plan.nature]:e.plan?.workshop?.working!=null?builds[e.plan.workshop.working].name:e.kind==='meet'?gatherings[e.action][1]:e.kind==='walk'?'Исследование':e.kind==='pair'?'Прогулка друзей':commands[e.action]||activities[e.place])
  const panel=<section className="space-y-2 rounded-2xl border border-teal-300/30 bg-teal-950/60 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-teal-100">{privateView?'Личная игра':clock.isError?'Нет связи с домом':sync?'● Общий дом':'Связываемся с домом…'}</strong>
      <Button variant="soft" onClick={()=>{local(!privateView);warn('')}}>{privateView?'В общий дом':'Личная игра'}</Button>
    </div>
    {privateView?<p>Локальные прогулки и выбор времени видишь только ты. Общая планировка, кухня, грядка и дружба сохраняются для семьи.</p>:
      <p>Питомцы живут по времени семьи даже без зрителей. Зов и игры видят все. Камера, пауза и повтор дел остаются у тебя.</p>}
    {sync&&event&&<>
      <p data-event={event.at}>С {time.format(event.at)} · {describe(event)}</p>
      <details onToggle={e=>expand(e.currentTarget.open)}>
        <summary className="cursor-pointer py-2 text-amber-100">Семейная летопись · {sync.events.length}</summary>
        <p>Последние события по времени семьи, включая время, когда дом был закрыт.</p>
        {!!recap.data?.length&&<details className="my-2 rounded-xl bg-slate-950/40 p-2">
          <summary className="cursor-pointer py-2">За последние сутки · {recap.data.reduce((n,h)=>n+h.total,0)} событий</summary>
          <p>По часам, от новых к старым. Совместная прогулка учитывается в обеих категориях.</p>
          {recap.data.map(h=><p className="py-1" key={h.at}>С {time.format(h.at)} · всего {h.total} · вместе {h.together} · прогулок {h.walks} · сон {h.sleep}</p>)}
        </details>}
        {recap.isError&&<p>Сводка за сутки временно недоступна.</p>}
        {sync.events.map(e=><p className="border-b border-white/10 py-2" key={e.at}>{time.format(e.at)} · {describe(e)}</p>)}
      </details>
    </>}
    {enabled&&clock.isError&&<p role="alert">Ожидаем подключения. Можно перейти в личную игру.</p>}
    {enabled&&error&&<p role="alert">{error}</p>}
    {command.isPending&&<p role="status">Передаём команду…</p>}
  </section>
  return {shared,panel,waiting:enabled&&!sync,privateView}
}
