import {useState} from 'react'
import {useQuery,useQueryClient,useMutation} from '@tanstack/react-query'
import {rpc} from '../lib/api'
import {rooms} from '../lib/homeWorld'
import {edge,growRow,buildZones,columns,icons,limit,names,originals,paints,place,rotate,type Layouts} from '../lib/homeLayout'
import {Button} from '../components/ui'

type Draft={zone:number;revision:number;past:number[][];cells:number[]}
export function useLayoutEditor(id:string,zone:number,owned:number[],open:(n:number)=>void){
  const key=['home-layout',id]
  const client=useQueryClient()
  const plans=useQuery({queryKey:key,queryFn:()=>rpc<Layouts>('home_layout'),refetchInterval:15000})
  const [draft,set]=useState<Draft>()
  const [kind,pick]=useState(1),[selected,select]=useState(-1)
  const [message,tell]=useState('')
  const save=useMutation({
    mutationFn:async(d:Draft)=>{
      await client.cancelQueries({queryKey:key})
      return rpc<Layouts>('home_layout',{p_zone:d.zone,p_revision:d.revision,p_cells:d.cells})
    },
    onSuccess:async data=>{
      await client.cancelQueries({queryKey:key})
      client.setQueryData(key,data)
      set(undefined);tell('Готово! Планировка сохранена для всей семьи.')
      void plans.refetch()
    },
    onError:()=>{tell('Не удалось сохранить. Проверь связь и повтори. Черновик пока открыт.');void plans.refetch()}
  })
  const busy=save.isPending
  function begin(n:number){
    const room=plans.data?.[n]??{revision:0,cells:[]}
    set({...room,zone:n,past:[]});select(-1);pick(n===5?7:1);tell('');open(n)
  }
  function change(cells:number[],index=-1){
    if(!draft||busy)return
    set({...draft,past:[...draft.past.slice(-39),draft.cells],cells})
    select(index);tell('')
  }
  const cells=draft?.cells??[],n=columns(zone),v=cells[selected]??0
  function tap(i:number){
    if(!draft||busy||i<0||i>=cells.length)return
    if(cells[i]===-1){change(edge(cells,n,i%n,true));return}
    if(i===selected){select(-1);return}
    if(selected<0&&cells[i]){select(i);return}
    change(place(cells,selected,i,kind))
  }
  function replace(value:number){
    const copy=cells.slice()
    copy[selected]=value;change(copy,value?selected:-1)
  }
  const conflict=draft&&(plans.data?.[zone]?.revision??0)!==draft.revision
  const options=names.map((_,k)=>k).filter(k=>k>0&&(k<=6||(zone===5&&k<=12)||(zone===1&&k>=13&&owned.includes(originals[k-13]))))
  const layouts=draft?{...plans.data,[draft.zone]:{cells,revision:draft.revision}}:plans.data??{}
  const controls=draft?<fieldset disabled={busy} className="min-w-0 space-y-2 rounded-2xl border border-teal-300/30 bg-slate-950/60 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-amber-100">{rooms[zone]} · {cells.filter(c=>c!==-1).length} из {limit(zone)} клеток</strong>
      <Button variant="ghost" disabled={!draft.past.length} onClick={()=>{
        set({...draft,cells:draft.past.at(-1)!,past:draft.past.slice(0,-1)});select(-1);tell('')
      }}>Шаг назад</Button>
    </div>
    <div className="flex flex-wrap gap-1">
      <Button disabled={cells.length>=limit(zone)} onClick={()=>change(growRow(cells,n))}>{zone===5?'Расширить двор':'Расширить комнату'}</Button>
      <Button variant="soft" disabled={!cells.length||cells.slice(-n).some(c=>c>0)} onClick={()=>change(cells.slice(0,-n))}>Убрать ряд</Button>
    </div>
    {!cells.length?<p>Добавь первый ряд перед {zone===5?'воротами':'комнатой'}. Проход для питомцев останется свободным.</p>:<>
      <select aria-label="Предмет" className="min-h-11 w-full rounded-xl bg-slate-800 px-2" value={kind} onChange={e=>{pick(Number(e.target.value));select(-1)}}>
        {options.map(k=><option key={k} value={k}>{icons[k]} {names[k]}</option>)}
      </select>
      <p aria-live="polite">{v?names[v%20]+' · Выбери новое место или нажми на другой предмет для обмена.': 'Нажми на пустое место в 3D или на схеме. Чтобы передвинуть предмет, выбери его.'}</p>
      <div className="grid gap-1" style={{gridTemplateColumns:'repeat('+n+',minmax(0,1fr))'}}>
        {cells.map((c,i)=><button type="button" className={'min-h-11 rounded-lg border text-lg '+(selected===i?'border-yellow-300 bg-yellow-300/30':'border-white/20 bg-teal-900/50')}
          key={i} onClick={()=>tap(i)} aria-pressed={i===selected} aria-label={'Место '+(i+1)+' · '+(c===-1?'Достроить':names[c%20])}>{c===-1?'▧':icons[c%20]}</button>)}
      </div>
      <details>
        <summary className="cursor-pointer py-3 text-accent">Изменить форму площадки</summary>
        <p>Укороти нужную полосу с переднего края. Для возврата нажми на заштрихованное место. Сначала убери мебель с края.</p>
        <div className="grid gap-1" style={{gridTemplateColumns:'repeat('+n+',minmax(0,1fr))'}}>
          {Array.from({length:n},(_,i)=><button type="button" className="min-h-11 rounded-lg bg-slate-700 disabled:opacity-40" key={i} aria-label={'Укоротить полосу '+(i+1)}
            disabled={edge(cells,n,i,false)===cells} onClick={()=>change(edge(cells,n,i,false))}>− {i+1}</button>)}
        </div>
      </details>
      {!!v&&<div className="flex flex-wrap gap-1">
        <Button variant="soft" onClick={()=>replace(rotate(v))}>Повернуть</Button>
        <Button variant="soft" onClick={()=>replace((v+80)%(80*paints.length))}>Цвет</Button>
        <Button variant="soft" onClick={()=>replace(0)}>{v%20>=13?'На старое место':'Убрать'}</Button>
      </div>}
      {cells.slice(-n).some(c=>c>0)&&<p className="text-xs">Чтобы уменьшить площадь, освободи последний ряд.</p>}
    </>}
    {conflict&&<p role="alert">Кто-то изменил эту часть дома. Загрузи семейный вариант, чтобы начать заново. <Button onClick={()=>begin(zone)}>Загрузить семейный вариант</Button></p>}
    <div className="flex flex-wrap gap-1">
      <Button disabled={busy||conflict||!draft.past.length} onClick={()=>save.mutate(draft)}>Сохранить для семьи</Button>
      <Button variant="ghost" onClick={()=>{set(undefined);tell('')}}>Отменить правки</Button>
    </div>
    <p className="text-xs">Для сохранения нужна связь. При выходе без сохранения черновик исчезнет.</p>
  </fieldset>:plans.data?<Button variant="soft" onClick={()=>begin(buildZones.includes(zone)?zone:zone===0?1:5)}>Планировка</Button>:
    plans.isError?<Button onClick={()=>void plans.refetch()}>Загрузить планировку</Button>:null
  return {layouts,editing:draft?.zone??0,tap,controls:<>{controls}{message&&<p role="status">{message}</p>}</>}
}
