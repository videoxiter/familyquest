import {builds,type Workshop} from '../lib/homeClock'
import {rooms} from '../lib/homeWorld'
import {Button} from '../components/ui'

export function WorkshopPanel({work,visit}:{work:Workshop;visit:(zone:number,invite:boolean)=>void}){
  const total=work.shifts+work.bonus
  const current=builds[Math.floor(total/64)]
  const progress=total%64
  const stage=['Собираем материалы','Готовим основу','Собираем детали','Украшаем'][Math.floor(progress/16)]
  return <section className="space-y-2 rounded-2xl border border-amber-300/30 bg-gradient-to-br from-amber-950/60 to-teal-950 p-3 text-sm">
    <div className="flex flex-wrap justify-between gap-2 font-bold text-amber-100"><h3>Мастерская питомцев</h3><span>Готово · {Math.floor(total/64)} из 4</span></div>
    {current?<><p className="text-base font-semibold">{current.name} · {rooms[current.zone]}</p>
      <progress className="block h-3 w-full accent-amber-400" aria-label={current.name} value={progress} max={64}/>
      <p>{stage} · {progress} из 64</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={()=>visit(current.zone,false)}>К проекту</Button>
        <Button variant="soft" onClick={()=>visit(current.zone,true)} disabled={work.working!==null}>
          {work.working!==null?work.scheduled?'Идёт смена':'Идёт показ':'Позвать мастеров'}</Button>
      </div></>:<p>Все проекты готовы! Загляни в беседку и фруктовый сад.</p>}
    <p>Смены питомцев · {work.shifts}　Материалы от семьи · {work.bonus}</p>
    <details>
      <summary className="cursor-pointer py-2 text-amber-100">Все проекты и правила</summary>
      <p>С 06:00 до 21:30 каждые полчаса питомцы сами выходят на минутную смену. Для зачёта нужно хотя бы 40 секунд без смены занятия. Дом можно закрыть.</p>
      <p className="my-2">Смена даёт 1 единицу, одобренное дело добавляет до 4 при следующем событии. «Позвать мастеров» показывает работу всей семье без дополнительных материалов.</p>
      {builds.map((b,i)=><div key={b.name} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-2">
        <span>{total>=(i+1)*64?'✓ ':''}{b.name} · {Math.min(64,Math.max(0,total-i*64))}/64</span>
        {total>=i*64&&<Button variant="soft" onClick={()=>visit(b.zone,false)}>{rooms[b.zone]}</Button>}
      </div>)}
    </details>
  </section>
}
