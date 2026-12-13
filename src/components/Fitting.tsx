import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { rpc } from '../lib/api'
import { levels, outfit, sections, wardrobeKey, worn, type Closet, type Look, type Section } from '../lib/wardrobe'
import { Animal, type Kind } from './Animal'
import { PetView } from './PetView'
import { Button } from './ui'
import './wardrobe.css'

type Props={kind:Kind;id:string;done:number;data:Closet}
export function Fitting({kind,id,done,data}:Props){
  const client=useQueryClient()
  const [slot,choose]=useState(data.worn[kind]??1)
  const [section,browse]=useState<Section>('hat')
  const [drafts,change]=useState<Record<number,Look>>({})
  const [revision,base]=useState(data.revision)
  const [saved,notice]=useState(false)
  const looks=data.outfits[kind]??{}
  const draft=drafts[slot]??looks[slot]??{}
  const preview=outfit(done,draft)
  const locked=Object.values(draft).find(item=>(levels[item]??0)>done || (item==='winter'&&!data.december&&!data.winter))
  const stale=revision!==data.revision
  const save=useMutation({
    mutationFn:()=>rpc<Closet>('my_wardrobe',{p_species:kind,p_slot:slot,p_look:draft,p_revision:revision}),
    onSuccess:async result=>{
      await client.cancelQueries({queryKey:wardrobeKey(id)})
      client.setQueryData(wardrobeKey(id),result)
      base(result.revision)
      notice(true)
      change(prev=>{const rest={...prev};delete rest[slot];return rest})
    },
    onError:()=>void client.invalidateQueries({queryKey:wardrobeKey(id)})
  })
  function update(look:Look){
    notice(false);save.reset()
    change({...drafts,[slot]:look})
  }
  function tryOn(item:string){
    update({...draft,[section]:item})
    const scene=document.querySelector('.dress-scene')
    if(scene && scene.getBoundingClientRect().bottom<210)scene.scrollIntoView({block:'center'})
  }
  const options={none:'Снять',...sections[section][1]}
  return <div className="space-y-3">
    <Model kind={kind} done={done} look={preview}/>
    <fieldset disabled={save.isPending} className="min-w-0 space-y-3">
      <legend className="sr-only">Гардероб спутника</legend>
      <div className="grid grid-cols-3 gap-1">
        {[1,2,3].map(n=><button key={n} className="dress-chip" aria-pressed={slot===n}
          onClick={()=>{choose(n);notice(false);save.reset()}}>{'№ '+n}{data.worn[kind]===n?' ✓':looks[n]?'':' +'}{drafts[n]?' •':''}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
        {(Object.keys(sections) as Section[]).map(k=><button key={k} className="dress-chip" aria-pressed={section===k}
          onClick={()=>browse(k)}>{sections[k][0]}</button>)}
      </div>
      <div className="flex flex-wrap justify-center gap-1 rounded-2xl bg-black/20 p-2">
        {Object.entries(options).map(([item,title])=><button className="dress-chip" key={item}
          aria-pressed={preview[section]===item} onClick={()=>tryOn(item)}>
          {title}{levels[item]>done?' · '+levels[item]+' дел':item==='winter'&&!data.winter?' · декабрь':''}
        </button>)}
      </div>
      {section==='hat' && <p className="text-sm text-amber-100">{data.winter?'Новогодний колпак в коллекции!':'Сохрани образ с колпаком в декабре по времени семьи, чтобы носить его весь год.'}</p>}
      <div className="flex flex-wrap justify-center gap-1">
        <Button variant="ghost" onClick={()=>update({})}>По уровню</Button>
        <Button variant="ghost" onClick={()=>update(worn(data,kind)??{})}>Как сейчас</Button>
      </div>
      {locked && <p role="status">{locked==='winter'?'Колпак можно получить в декабре.':'Только примерка. Нужно одобренных дел — '+levels[locked]+'.'}</p>}
      {stale?<><p role="alert">Гардероб изменился на другом устройстве. Обновление уберёт черновики.</p>
        <Button onClick={()=>{base(data.revision);change({});notice(false);save.reset()}}>Обновить примерочную</Button></>:
        <Button className="w-full" disabled={!!locked||save.isPending} onClick={()=>save.mutate()}>{save.isPending?'Сохраняю…':'Сохранить и надеть № '+slot}</Button>}
      {save.isError&&!stale && <p role="alert">Не удалось сохранить образ. Проверь связь и доступность вещей.</p>}
      {saved&&!stale && <p role="status">Комплект № {slot} надет ✓</p>}
      <p className="text-sm text-mist-300">✓ надет · + свободен · • черновик. Сохранение заменяет выбранный комплект. Черновики исчезнут при закрытии или смене зверька.</p>
    </fieldset>
  </div>
}

export function Model({kind,done,look}:{kind:Kind;done:number;look:Look}){
  return <div className="dress-scene" data-sky={look.sky} data-spark={look.spark}>
    <PetView kind={kind} level={done} look={look}>
      <div className="pal-hop" key={kind}><Animal kind={kind} done={done} look={look}/></div>
    </PetView>
  </div>
}
