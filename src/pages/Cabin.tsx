import { useRef, useState } from 'react'
import { Fox } from '../components/Adventure'

export type Point=[number,number]
export type Photo={date:string;phase:'morning'|'day'|'evening'|'night';fed:number;items:Record<number,Point>}
export const periods={morning:'Утро',day:'День',evening:'Вечер',night:'Ночь'}
export const names=['Кресло','Цветок','Торшер','Книжная полка','Часы','Подушка','Мишка','Кубок']
export const spots:Point[]=[[22,73],[83,80],[11,52],[52,27],[79,17],[34,85],[65,82],[14,38]]

export function Snack({flavor}:{flavor:string}) {
  return <svg viewBox="0 0 64 64" aria-hidden="true" className="den-snack">
    {flavor==='apple'?<>
      <path d="M32 22Q30 10 24 6" fill="none" stroke="#ad6b38" strokeWidth="5" strokeLinecap="round"/>
      <path d="M32 18Q34 2 50 6Q47 18 32 18" fill="#86dd70"/>
      <path d="M32 20C7 8 1 36 17 55Q23 62 32 57Q42 62 48 55C64 34 56 7 32 20" fill="#f45351"/>
      <path d="M16 35Q16 27 23 26" stroke="#ffc69e" strokeWidth="5" strokeLinecap="round" fill="none"/>
    </>:flavor==='berry'?<>
      <path d="M35 21Q27 3 10 6Q14 23 35 21M35 21Q35 4 54 7Q49 22 35 21" fill="#83d980"/>
      {[[31,27],[19,42],[45,41]].map(([x,y])=><g key={x} transform={'translate('+x+' '+y+')'}>
        <circle r="15" fill="#758aff" stroke="#343c88" strokeWidth="2"/>
        <path d="M-5-4L0-10L4-4L10-2L4 2L5 8L0 5L-6 8L-5 2L-10-2Z" fill="#394786"/>
        <circle cx="-8" cy="-8" r="3" fill="#d1dcff"/>
      </g>)}
    </>:<>
      <path d="M5 38A27 23 0 0 1 59 38Q59 55 32 55Q5 55 5 38" fill="#d77931"/>
      <ellipse cx="32" cy="33" rx="27" ry="20" fill="#ffc365"/>
      <path d="M24 18Q14 25 15 33M37 18Q27 25 27 33M49 22Q41 27 40 34" stroke="#fff1bc" strokeWidth="5" strokeLinecap="round" fill="none"/>
    </>}
  </svg>
}
export function Furniture({item}:{item:number}) {
  const designs=[
    <g fill="#b6354d">
      <path d="M22 84v12M78 84v12" stroke="#512938" strokeWidth="9"/>
      <rect x="14" y="12" width="72" height="70" rx="22" stroke="#ff9682" strokeWidth="4"/>
      <path fill="#ed5d60" d="M12 61H88V88H12Z"/>
      <rect x="4" y="50" width="20" height="38" rx="9"/><rect x="76" y="50" width="20" height="38" rx="9"/>
      <rect x="24" y="60" width="52" height="16" rx="7" fill="#ff9271"/>
      <path d="M31 33L60 27L68 55L39 59Z" fill="#ffd47f"/>
    </g>,
    <g fill="#4fc58b">
      <path d="M48 69Q18 49 14 29Q44 24 48 53Q25 23 55 6Q74 31 54 54Q61 20 89 29Q89 55 48 69" stroke="#155750" strokeWidth="4"/>
      <path fill="#fa815b" d="M24 61H76L69 92H31Z"/><rect x="20" y="56" width="60" height="10" rx="4" fill="#ffcd84"/>
    </g>,
    <g><path stroke="#633248" strokeWidth="8" d="M50 37V91M24 91H76"/>
      <circle cx="50" cy="40" r="13" fill="#fff3cd"/><path fill="#ffbf52" d="M29 9H71L84 44H16Z"/>
      <path fill="#ffe1a3" d="M45 9H55L62 44H38Z"/></g>,
    <g><rect x="4" y="22" width="92" height="62" rx="5" fill="#452538" stroke="#eca764" strokeWidth="6"/>
      {['#ef656d','#ffd783','#64c6bc','#88ade8','#da80b6'].map((c,i)=><rect key={c} x={12+i*15} y={31+i%3*8} width="12" height={49-i%3*8} rx="2" fill={c}/>)}</g>,
    <g><circle cx="50" cy="50" r="36" fill="#ffe9ba" stroke="#71394a" strokeWidth="8"/>
      <path stroke="#58354a" strokeWidth="5" strokeLinecap="round" fill="none" d="M50 26V50L66 59"/></g>,
    <g><path fill="#864796" stroke="#f4abab" strokeWidth="4" d="M8 32Q53 19 92 32Q84 54 92 76Q50 86 8 76Q16 54 8 32Z"/>
      <path fill="#ffd5a1" d="M50 34L56 47L72 49L60 58L63 72L50 64L37 72L40 58L28 49L44 47Z"/></g>,
    <g fill="#aa5e3b"><circle cx="50" cy="69" r="26"/><circle cx="29" cy="19" r="13"/><circle cx="71" cy="19" r="13"/>
      <circle cx="50" cy="38" r="29" fill="#d69055"/><ellipse cx="50" cy="48" rx="15" ry="12" fill="#ffe6bf"/>
      <g fill="#382537"><circle cx="38" cy="34" r="3"/><circle cx="62" cy="34" r="3"/><circle cx="50" cy="44" r="4"/></g>
      <path stroke="#f1565e" strokeWidth="7" d="M30 63H70"/></g>,
    <g fill="#ffcb4e"><path stroke="#ffdb7b" strokeWidth="7" fill="none" d="M31 23H9Q9 54 34 52M69 23H91Q91 54 66 52"/>
      <path d="M23 13H77Q77 57 56 60V78H72V89H28V78H44V60Q23 57 23 13"/>
      <path fill="#fff4bc" d="M50 21L57 34L68 35L58 43L60 54L50 47L39 54L42 43L32 35L44 34Z"/></g>,
  ]
  return <svg viewBox="0 0 100 100" aria-hidden="true">{designs[item-1]}</svg>
}

type Edit={selected:number;busy:boolean;select:(n:number)=>void;move:(n:number,point:Point)=>void}
export function Cabin({photo,edit,play,reaction}:{photo:Photo;edit?:Edit;play?:()=>void;reaction?:string}) {
  const scene=useRef<HTMLDivElement>(null)
  const drag=useRef<{x:number;y:number;id:number}|null>(null)
  const [preview,setPreview]=useState<{item:number;pos:Point}|null>(null)
  const night=photo.phase==='night'
  function location(e:React.PointerEvent|React.MouseEvent):Point {
    const rect=scene.current!.getBoundingClientRect()
    return [Math.max(10,Math.min(90,Math.round((e.clientX-rect.left)*100/rect.width))),
      Math.max(18,Math.min(85,Math.round((e.clientY-rect.top)*100/rect.height)))]
  }
  const portrait=<Fox fed={photo.fed} festive={photo.date.slice(5,7)==='12'} sleeping={night && !reaction}/>
  return <div ref={scene} className="cabin" data-time={photo.phase} data-edit={!!edit}>
    <span className="cabin-sun"/>
    <img draggable={false} src="./art/fox-cabin.svg" alt="Домик с камином и видом на лес"/>
    <svg viewBox="0 0 600 400" className="cabin-fire" aria-hidden="true">
      <g><path fill="#fc5730" d="M458 240Q429 228 458 185Q454 209 469 207Q492 185 481 167Q517 193 506 218L518 200Q527 231 500 240"/>
      <path fill="#ffdb67" d="M471 239Q454 228 478 200Q476 219 492 206Q513 234 488 239"/></g>
    </svg>
    {play?<button onClick={play} className="cabin-fox" aria-label="Погладить Искру" disabled={!!edit}>
      <span key={reaction}>{portrait}</span>{reaction && <b key={'icon-'+reaction} aria-hidden="true">{reaction==='♥'?reaction:<Snack flavor={reaction}/>}</b>}
    </button>:<div className="cabin-fox">{portrait}</div>}
    {edit && <button className="absolute inset-0" disabled={edit.busy} aria-label="Поставить предмет в центр комнаты"
      onClick={e=>edit.selected && edit.move(edit.selected,e.detail?location(e):[50,50])}/>}
    {Object.entries(photo.items).map(([code,at])=>{
      const n=Number(code)
      const [x,y]=preview?.item===n?preview.pos:at
      const style={left:x+'%',top:y+'%'}
      if(!edit) return <div key={n} className="cabin-object" style={style}><Furniture item={n}/></div>
      return <button key={n} className="cabin-object" style={style} aria-pressed={edit.selected===n}
        aria-label={names[n-1]} disabled={edit.busy} onClick={()=>edit.select(n)}
        onPointerDown={e=>{
          if (!e.isPrimary || e.button!==0) return
          drag.current={x:e.clientX,y:e.clientY,id:e.pointerId}
          e.currentTarget.setPointerCapture(e.pointerId)
          edit.select(n)
        }}
        onPointerMove={e=>{
          const from=drag.current
          if(from?.id===e.pointerId && Math.hypot(e.clientX-from.x,e.clientY-from.y)>4)
            setPreview({item:n,pos:location(e)})
        }}
        onPointerCancel={()=>{drag.current=null;setPreview(null)}}
        onPointerUp={e=>{
          const from=drag.current
          if(from?.id!==e.pointerId)return
          drag.current=null
          setPreview(null)
          if(Math.hypot(e.clientX-from.x,e.clientY-from.y)>4)edit.move(n,location(e))
        }}><Furniture item={n}/></button>
    })}
  </div>
}
