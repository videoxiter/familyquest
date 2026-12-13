import { useState } from 'react'
import { saveShots,shots } from '../lib/petFeelings'
import { Button } from './ui'

export function PetMoments({id}:{id:string}){
  const [list,set]=useState(()=>shots(id))
  const [error,fail]=useState(false)
  if(!list.length)return null
  return <section className="space-y-3 rounded-2xl bg-teal-950/60 p-4">
    <h2 className="text-xl font-bold text-amber-100">Моменты из гостиной</h2>
    <p className="text-sm">До 12 последних кадров этого профиля в этом браузере. Нажми на фото, чтобы скачать.</p>
    {error&&<p role="alert">Браузер не разрешил удалить снимок.</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map(s=>
      <figure key={s.id} className="rounded-xl bg-slate-950/40 p-2">
        <a download={'FamilyQuest-'+s.day+'.jpg'} href={s.image}><img className="w-full rounded-lg" src={s.image} alt={s.title}/></a>
        <figcaption className="mt-2 text-sm">{s.title} · {s.day}</figcaption>
        <Button variant="ghost" onClick={()=>{
          const rest=list.filter(item=>item.id!==s.id)
          try{saveShots(id,rest);set(rest)}catch{fail(true)}
        }}>Удалить снимок</Button>
      </figure>)}</div>
  </section>
}
