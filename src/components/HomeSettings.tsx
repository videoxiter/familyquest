import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { backgrounds, sections, useHomeView, type Block, type HomeView } from '../lib/homeView'
import { rpc } from '../lib/api'
import { Button, Card } from './ui'
import { Landscape } from './Landscape'

export function HomeSettings({id}:{id:string}) {
  const view = useHomeView(id)
  const client = useQueryClient()
  const [draft,setDraft] = useState<HomeView>()
  const save = useMutation({
    mutationFn:(data:HomeView)=>rpc<void>('save_home_view',{p_backdrop:data.backdrop,p_blocks:data.blocks}),
    onSuccess:async (_,data)=>{
      await client.cancelQueries({queryKey:['home-view',id]})
      client.setQueryData(['home-view',id],data)
      setDraft(undefined)
    }
  })
  const value = draft ?? view.data
  if (!value) return view.isError?<Button onClick={()=>void view.refetch()}>Загрузить оформление</Button>:null
  const all = Object.keys(sections) as Block[]
  const shown = value.blocks.length ? value.blocks : all
  const hidden = all.filter(key=>!shown.includes(key))
  function move(index:number,offset:number) {
    const list = [...shown]
    list.splice(index+offset,0,...list.splice(index,1))
    setDraft({backdrop:value!.backdrop,blocks:list})
  }
  return <Card>
    <fieldset disabled={save.isPending} className="min-w-0 space-y-3">
      <h2 className="font-semibold">Фон и блоки «Сегодня»</h2>
      <p className="text-sm text-mist-300">Личный фон не меняет общую экспедицию.</p>
      <div className="grid grid-cols-2 gap-2">
        {Object.entries(backgrounds).map(([name,label])=><button key={name}
          aria-pressed={value.backdrop===name} className="overflow-hidden rounded-xl border-2 border-white/10 text-sm aria-pressed:border-accent"
          onClick={()=>setDraft({...value,backdrop:name as HomeView['backdrop']})}>
          <div className="h-16"><Landscape name={name as HomeView['backdrop']}/></div>
          <span className="block p-1">{label}</span>
        </button>)}
      </div>
      <h3 className="font-semibold">Порядок блоков</h3>
      <p className="text-sm text-mist-300">{value.blocks.length?'Свой порядок · одна колонка на всех экранах.':'Сейчас порядок зависит от оформления. Перемести блок или скрой его, чтобы задать свой порядок сверху вниз.'}</p>
      {shown.map((key,i)=><div key={key} className="flex items-center gap-1 border-b border-white/10 pb-1 text-sm">
        <span className="min-w-0 flex-1">{sections[key]}</span>
        {([-1,1]).map(step=><button key={step} disabled={!shown[i+step]} aria-label={sections[key]+(step<0?' выше':' ниже')}
          onClick={()=>move(i,step)} className="size-11 rounded-xl bg-white/10 text-xl disabled:opacity-25">{step<0?'↑':'↓'}</button>)}
        {key!=='tasks' && key!=='priority' && <button className="min-h-11 px-1 text-accent" aria-label={'Скрыть '+sections[key]}
          onClick={()=>setDraft({...value,blocks:shown.filter(k=>k!==key)})}>Скрыть</button>}
      </div>)}
      {hidden.map(key=><Button key={key} variant="soft" onClick={()=>setDraft({...value,blocks:[...shown,key]})}>+ {sections[key]}</Button>)}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!draft} onClick={()=>save.mutate(value)}>Сохранить вид</Button>
        <Button variant="ghost" onClick={()=>save.mutate({backdrop:'default',blocks:[]})}>Сбросить фон и порядок</Button>
      </div>
      {save.isError && <p role="alert">Не удалось сохранить вид. Повтори попытку.</p>}
      {save.isSuccess && !draft && <p role="status">Вид сохранён</p>}
    </fieldset>
  </Card>
}
