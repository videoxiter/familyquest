import { outfit, scarves, useWardrobe, worn, type Look } from '../lib/wardrobe'
import { friendship, traits } from '../lib/friendship'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { rpc } from '../lib/api'
import './pals.css'

export const pals = {
  rabbit:['Заяц','Прыг','Быстрый старт','Находит самое короткое дело на сегодня.','#efedf9','#ee9da6'],
  owl:['Сова','Луна','Точный план','Сначала покажет исправления, затем просроченные дела и ближайшие сроки.','#ae94dc','#664988'],
  squirrel:['Белка','Ириска','Копилка','Считает, сколько монет осталось до каждого обычного приза.','#ec8346','#923f36'],
  cat:['Кот','Барсик','Тихая минутка','Проводит минутную паузу с плавным ритмом и таймером.','#8fb9ce','#455d84'],
  penguin:['Пингвин','Пломбир','Ледяная память','Показывает все карточки на три секунды один раз за раунд игры «Найди пары».','#355888','#122e59'],
} as const
export type Kind=keyof typeof pals
export type PalState={species:Kind|'none';names:Partial<Record<Kind,string>>;revision:number;done:number}
export const palKey=(id:string)=>['familiar',id]
export function usePal(id:string){
  return useQuery({queryKey:palKey(id),queryFn:()=>rpc<PalState>('my_familiar'),staleTime:15000,refetchInterval:60000})
}
export function Animal({kind,done=0,look}:{kind:Kind;done?:number;look?:Look}){
  const style=outfit(done,look)
  const [,,,,fur,shade]=pals[kind]
  const bird=kind==='owl'||kind==='penguin'
  return <svg className="pal-art" viewBox="0 0 160 160" aria-hidden="true">
    <ellipse cx="80" cy="147" rx="56" ry="8" fill="#04132755"/>
    {kind==='squirrel' && <g className="pal-tail"><path d="M92 141Q152 153 157 93C160 25 101 37 112 74Q135 56 136 89Q135 111 92 116" fill={fur}/><path d="M109 138Q148 133 152 98Q139 122 104 120" fill="#ffd7a3"/></g>}
    {kind==='cat' && <path className="pal-tail" d="M98 140Q147 145 146 117Q146 97 136 107" fill="none" stroke={fur} strokeWidth="14" strokeLinecap="round"/>}
    {style.back==='wings' && [-1,1].map(n=><g key={n} transform={'translate(80 0) scale('+n+' 1)'}>
      <path d="M30 119Q89 112 74 61Q60 76 41 80Z" fill="#cfa7ff" stroke="#f6e8ff" strokeWidth="3"/>
      <path d="M41 118Q73 125 76 92Q61 101 44 100Z" fill="#a5f8ee" stroke="#efffff" strokeWidth="3"/></g>)}
    {style.back==='bag' && <g><rect x="21" y="82" width="118" height="51" rx="13" fill="#ab4b26" stroke="#f9aa58" strokeWidth="4"/><path d="M20 111H140" stroke="#ffc98e" strokeWidth="5"/></g>}
    {style.coat==='cape' && <path d="M48 91Q36 105 18 135Q80 156 142 135Q124 105 112 91" fill="#7045b0" stroke="#ffd076" strokeWidth="3"/>}
    <path d="M44 138Q25 84 80 75Q135 84 116 138Q80 156 44 138" fill={fur}/>
    <ellipse cx="80" cy="121" rx="25" ry="24" fill="#ffefdb"/>
    {style.coat==='sweater' && <g><path fill="#cb3758" d="M42 96H118L122 136Q80 147 38 136Z"/><path d="M43 122L53 130L62 122L71 130L80 122L89 130L98 122L107 130L117 122" fill="none" stroke="#fffacc" strokeWidth="4"/></g>}
    {[1,-1].map(n=><g key={n} transform={'translate(80 0) scale('+n+' 1)'}>
      <ellipse cx="24" cy="142" rx="15" ry="7" fill={bird?'#ffb34e':shade}/>
      <path d="M30 90Q55 98 47 128Q29 133 24 106" fill={shade}/>
    </g>)}
    <g className="pal-head">
      {[1,-1].map(n=><g key={n} transform={'translate(80 0) scale('+n+' 1)'}>
        {kind==='rabbit'?<g transform="rotate(13 23 48)"><ellipse cx="23" cy="34" rx="13" ry="32" fill={fur}/><ellipse cx="23" cy="32" rx="7" ry="22" fill={shade}/></g>
          :kind==='cat'?<><path d="M9 49Q32 24 48 20L47 76" fill={fur}/><path d="M24 49L43 31L42 61" fill="#f3a5ab"/></>
          :kind==='squirrel'?<ellipse cx="33" cy="43" rx="14" ry="18" fill={shade}/>
          :kind==='owl'?<path d="M12 46L55 24L45 66" fill={shade}/>:null}
      </g>)}
      <rect x="28" y="38" width="104" height="72" rx="36" fill={fur}/>
      {bird?<g fill="#fff5df"><ellipse cx="60" cy="76" rx="25" ry="28"/><ellipse cx="100" cy="76" rx="25" ry="28"/><path d="M53 88L80 108L108 88" /></g>
        :<path d="M33 87Q59 77 80 90Q101 77 127 87Q123 111 80 111Q37 111 33 87" fill="#fff6e5"/>}
      {kind==='cat' && <path d="M70 42L74 52M80 41V55M90 42L86 52M42 88L19 83M42 94L18 97M118 88L141 83M118 94L142 97" stroke={shade} strokeWidth="4" strokeLinecap="round"/>}
      {kind==='squirrel' && <path d="M75 41Q80 31 96 30L91 42" fill={fur}/>}
      {[58,102].map(x=><g key={x}>
        {kind==='owl' && <circle cx={x} cy="73" r="18" fill="#ffc863" stroke={shade} strokeWidth="3"/>}
        <g className="pal-eye"><ellipse cx={x} cy="73" rx={kind==='owl'?11:6} ry={kind==='owl'?12:8} fill="#19233f"/><circle cx={x+2} cy="69" r="2.6" fill="white"/></g>
        <ellipse cx={x<80?48:112} cy="86" rx="7" ry="3" fill="#ff9a94" opacity=".8"/>
      </g>)}
      {bird?<path d="M71 86Q80 79 89 86L80 96Z" fill="#ef922f"/>:<g>
        <path d="M73 87Q80 83 87 87Q80 99 73 87" fill="#5b3045"/>
        <path d="M69 94Q74 101 80 94Q86 101 91 94" fill="none" stroke="#5b3045" strokeWidth="2.5" strokeLinecap="round"/>
      </g>}
    </g>
    {style.eyes!=='none' && <g stroke="#24304f" strokeWidth="3.5" fill={style.eyes==='sun'?'#142d4bdf':'#8de8ff26'}>
      <circle cx="58" cy="74" r="18"/><circle cx="102" cy="74" r="18"/><path d="M76 74H84M40 74L28 69M120 74L132 69"/>
      <path d="M46 69L55 62M90 69L99 62" stroke="white" opacity=".8"/></g>}
    {style.hat==='beret' && <g transform="rotate(-12 80 38)"><ellipse cx="80" cy="35" rx="39" ry="16" fill="#ec4262"/><ellipse cx="83" cy="18" rx="5" ry="5" fill="#af2456"/><path d="M48 43H109" stroke="#aa2851" strokeWidth="7"/></g>}
    {style.hat==='winter' && <g><path d="M37 43Q71-22 136 32L119 35Q102 27 122 42" fill="#e73650"/><circle cx="134" cy="34" r="12" fill="white"/><rect x="33" y="35" width="92" height="14" rx="7" fill="#fff5ec"/></g>}
    {style.hat==='wizard' && <g><path d="M48 40L80 1L112 40" fill="#8254de"/><ellipse cx="80" cy="40" rx="46" ry="7" fill="#5b35b9"/><path d="M80 13L84 21L92 24L84 27L80 34L76 27L68 24L76 21Z" fill="#ffe183"/></g>}

    {style.scarf!=='none' && <path d="M46 104Q80 117 114 104L112 114L103 116L111 132L97 134L91 118Q68 121 46 114" fill={scarves[style.scarf!]}/>}
    {style.badge==='bow' && <path d="M80 117L61 108V127L80 120L99 127V108Z" fill="#ff5781" stroke="#962257" strokeWidth="2"/>}
    {style.badge==='star' && <path d="M80 106L84 113L93 114L86 120L88 128L80 124L72 128L74 120L67 114L76 113Z" fill="#ffd060"/>}
    {style.hat==='crown' && <path d="M64 42L58 21L72 29L80 15L88 29L102 21L96 42Z" stroke="#d58339" strokeWidth="2" fill="#ffdb6f"/>}
  </svg>
}

export function PalLink({id}:{id:string}){
  const {data}=usePal(id)
  const closet=useWardrobe(id)
  const [jump,bounce]=useState(0)
  const [pat,touch]=useState(false)
  const previous=useRef<number|undefined>(undefined)
  const [happy,celebrate]=useState(false)
  useEffect(()=>{
    if(!data)return
    if(previous.current!==undefined && data.done>previous.current) {
      bounce(n=>n+1)
      celebrate(true)
    }
    previous.current=data.done
  },[data])
  useEffect(()=>{
    if(!happy)return
    const timer=setTimeout(()=>celebrate(false),4500)
    return ()=>clearTimeout(timer)
  },[happy])
  useEffect(()=>{
    if(!pat)return
    const timeout=setTimeout(()=>touch(false),3500)
    return ()=>clearTimeout(timeout)
  },[jump,pat])
  if(!data || data.species==='none') return <Link className="mb-3 inline-flex min-h-11 items-center text-accent" to="/pals">🐾 Выбрать своего зверька →</Link>
  const kind=data.species
  return <div className="pal-strip">
    <button aria-label="Погладить спутника" onClick={()=>{bounce(jump+1);touch(true)}}>
      <span className={jump?'pal-hop':''} key={jump}><Animal kind={kind} done={data.done} look={worn(closet.data,kind)}/></span>
    </button>
    <Link to="/pals"><strong>{data.names[kind]||pals[kind][1]}</strong> · {pals[kind][2]} →
      <span className="text-sm text-teal-100">Дружба · {friendship(data.done).level} / 50</span>
      {(happy||pat) && <span role="status" className="text-sm text-amber-100">{traits[kind][pat?2:1]}</span>}</Link>
  </div>
}
