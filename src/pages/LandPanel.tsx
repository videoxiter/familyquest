import {useState} from 'react'
import {useMutation,useQueryClient} from '@tanstack/react-query'
import {Button} from '../components/ui'
import {rpc} from '../lib/api'
import {skies,plots,phases,parks,cues,wildlife,party,type Land} from '../lib/land'

const tabs=['Огород','Обитатели','Погода','Праздник','За беседкой']
const care=['Полить','Прополоть','Удобрить']
export function LandPanel({land,id,timezone,visit,photo,stock}:{land:Land;id:string;timezone:string;visit:(zone:number)=>void;photo:()=>void;stock:number}){
  const [tab,choose]=useState(0),[seed,plant]=useState(0),[msg,note]=useState('')
  const client=useQueryClient(),key=['land',id]
  const change=useMutation({
    mutationFn:({a,i,v}:{a:string;i:number;v:number})=>rpc<Land>('living_land',{p_action:a,p_index:i,p_value:v,p_revision:land.revision}),
    onMutate:async()=>{note('');await client.cancelQueries({queryKey:key})},
    onSuccess:async(next,{a,i})=>{
      await client.cancelQueries({queryKey:key})
      client.setQueryData(key,next)
      if(a==='watch'||a==='party'){
        await client.invalidateQueries({queryKey:['shared-home',id]})
        visit(a==='party'?(i===3?2:5):[14,6,14,6,6,5,13,1,5,5,5,5,6,6][i])
        note('Друзья в пути. Занятие видно всей семье.')
      }else if(a==='collect'){
        await client.invalidateQueries({queryKey:['big-house',id]})
        note('Урожай в кладовой. На кухне можно приготовить садовый десерт.')
      }else note(a==='vote'?'Голос сохранён. До окончания выбора его можно изменить.':a==='plant'?'Семена посажены.':'Готово! Урожай созреет быстрее.')
    },
    onError:()=>{note('Действие не подтверждено. Проверь связь и состояние участка, затем повтори через пару секунд.');void client.invalidateQueries({queryKey:key})}
  })
  const act=(a:string,i:number,v=0)=>change.mutate({a,i,v})
  const busy=change.isPending
  const sky=land.sky
  return <section className="space-y-3 rounded-2xl border border-emerald-200/30 bg-gradient-to-br from-teal-950 to-slate-950 p-3 text-sm">
    <div className="flex flex-wrap justify-between gap-1"><h3 className="font-bold text-teal-100">Живая природа</h3><span>{skies[sky.weather]} · {String(sky.hour).padStart(2,'0')}:{String(sky.minute).padStart(2,'0')}</span></div>
    <div className="flex flex-wrap gap-1">{tabs.map((s,i)=><Button key={s} variant={tab===i?'primary':'soft'} aria-pressed={tab===i} onClick={()=>{choose(i);note('')}}>{s}</Button>)}</div>
    {tab===0&&<>
      <div className="flex flex-wrap items-center gap-2"><label>Семена <select className="min-h-11 rounded-lg bg-slate-900 p-2" value={seed} onChange={e=>plant(+e.target.value)}>
        {plots.map((p,i)=><option key={p} value={i}>{p}</option>)}</select></label>
        <Button variant="soft" onClick={()=>visit(6)}>К грядкам</Button></div>
      <div className="grid gap-2 lg:grid-cols-3">{land.plots.map((p,i)=><div key={i} className="space-y-2 rounded-xl bg-white/5 p-2">
        <strong>Грядка {i+1} · {p?plots[p.seed]:'Свободна'}</strong>
        {!p?<div><Button disabled={busy} onClick={()=>act('plant',i,seed)}>Посадить на грядке {i+1}</Button></div>:<>
          <progress className="block h-2 w-full accent-lime-400" aria-label={'Рост на грядке '+(i+1)} value={p.stage} max={4}/>
          <p>{phases[p.stage]} {p.seconds>0?'· ещё '+Math.ceil(p.seconds/60)+' мин':''}</p>
          {p.stage===4?<Button disabled={busy} onClick={()=>act('collect',i)}>Собрать с грядки {i+1}</Button>:<div className="flex flex-wrap gap-1">{care.map((name,k)=>
            <Button key={name} variant="soft" disabled={busy||!!(p.done&(1<<k))} onClick={()=>act('care',i,k)}>{p.done&(1<<k)?p.care&(1<<k)?'✓ ':'🐾 ':''}{name}</Button>)}</div>}
        </>}
      </div>)}</div>
      <p>Питомцы ухаживают за посадками сами. Урожай вырастет за час. Каждый шаг, который ты успеешь сделать раньше них, сэкономит 10 минут.</p>
      <div className="flex flex-wrap gap-2"><Button variant="soft" disabled={busy} onClick={()=>act('watch',13)}>Позвать садовников</Button><Button variant="soft" onClick={()=>visit(2)}>На кухню · запас {stock}</Button></div>
    </>}
    {(tab===1||tab===2)&&<>
      <p>{tab===1?'Днём заглядывают птицы, белки и бабочки. Вечером выходят ёжики и светлячки.':'Общая игровая погода обновляется каждые полчаса. Можно показать семье любую сцену, погода останется прежней.'}</p>
      <div className="flex flex-wrap gap-1">{wildlife.map((c,i)=>(tab===1?i<5:i>=5&&i<13)&&<Button key={c} variant="soft" disabled={busy} onClick={()=>act('watch',i)}>{cues[c]}</Button>)}</div>
    </>}
    {tab===3&&<>
      <p>Новый год · {land.year} · {land.festive} из 7. Готовьте праздник по порядку. Любую пройденную сцену можно повторить. В первые десять минут января запустится салют.</p>
      <div className="flex flex-wrap gap-1">{party.map((c,i)=><Button key={c} variant={i===land.festive?'primary':'soft'} disabled={busy||i>land.festive} onClick={()=>act('party',i)}>{i<land.festive?'✓ ':''}{cues[c]}</Button>)}</div>
      <Button variant="soft" onClick={photo}>Сохранить фото сцены</Button>
    </>}
    {tab===4&&<>
      <p>{land.deadline?'Голосуйте до '+new Date(land.deadline).toLocaleString('ru-RU',{timeZone:timezone})+'. Выбор завершится раньше, если проголосуют все. При равенстве побеждает первый проект в списке.':
        land.project!==null?parks[land.project]+' · '+land.points+' из 16 смен. Работа идёт с 06:15 до 21:45 каждые полчаса.':
        land.completed.length===8?'Парк готов!':'Голосование откроется после завершения четырёх проектов мастерской.'}</p>
      <Button onClick={()=>visit(15)}>Посмотреть участок</Button>
      <div className="grid gap-1 sm:grid-cols-2">{parks.map((name,i)=>land.completed.includes(i)?<p key={name}>✓ {name}</p>:
        <Button key={name} disabled={!land.deadline||busy} aria-pressed={i===land.mine} variant={i===land.mine?'primary':'soft'} onClick={()=>act('vote',i)}>{name}{land.deadline?' · '+land.votes[i]:''}</Button>)}</div>
    </>}
    {(msg||busy)&&<p role="status" className="text-amber-100">{busy?'Сохраняем…':msg}</p>}
  </section>
}
