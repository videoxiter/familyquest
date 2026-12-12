import { useId } from 'react'
import type { Backdrop } from '../lib/homeView'
import './landscape.css'

const sky = {
  forest:['#102b48','#44978a','#e5e9bb'], winter:['#172253','#557fba','#edaeac'],
  space:['#0d1539','#493481','#e489aa'], dawn:['#353e88','#ea7885','#ffda85'],
  sea:['#185784','#33afbd','#ffd59b'], city:['#10143d','#563d87','#ec8797'],
  default:['#142945','#0b1524','#0b0f14'],
}
export function Landscape({name}:{name:Backdrop}) {
  const id = 'view'+useId().replace(/[^a-z0-9]/gi,'')
  const [a,b,c]=sky[name]
  const snow=name==='winter'
  const dark=name==='space'||name==='city'
  return <svg className="landscape" viewBox="0 0 640 230" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id={id} x2="0" y2="1">
        <stop stopColor={a}/><stop offset=".65" stopColor={b}/><stop offset="1" stopColor={c}/>
      </linearGradient>
      <radialGradient id={id+'glow'}><stop stopColor={c} stopOpacity=".85"/><stop offset="1" stopColor={c} stopOpacity="0"/></radialGradient>
    </defs>
    <rect width="640" height="230" fill={'url(#'+id+')'}/>
    {name!=='default' && <>
      <circle cx="405" cy="93" r="115" fill={'url(#'+id+'glow)'}/>
      <circle className={name==='dawn'?'vista-rise':''} cx="405" cy="93" r={dark?36:30} fill={dark?'#fec7b7':'#fff0c1'}/>
      {name==='space' && <g transform="rotate(-19 405 93)">
        <path d="M373 77Q410 82 437 77M375 109Q410 117 436 109" stroke="#f4979b" strokeWidth="7" fill="none"/>
        <path d="M370 88C271 104 526 104 440 88" stroke="#ffe0ad" strokeWidth="5" fill="none"/>
        <path className="vista-comet" d="M170 8l65 23" stroke="#e9f9ff" strokeWidth="2"/>
      </g>}
      {dark && Array.from({length:54},(_,i)=><circle className="vista-star" key={i} cx={(i*79)%640} cy={(i*31)%126} r={i%3===0?1.6:.8} fill="white" style={{animationDelay:-i*.4+'s'}}/>)}
      {!dark && <g className="vista-cloud" fill="#ffffff38"><path d="M55 71Q85 57 112 61Q140 36 189 61Q229 58 242 71Z"/><path d="M428 52Q456 41 471 43Q510 19 541 41Q566 41 578 52Z"/></g>}
      {name!=='city' && <>
        <path d="M0 128L90 90L161 135L252 73L335 130L380 111L435 151L560 77L640 133V230H0Z" fill="#243960" opacity=".7"/>
        {name!=='forest' && <path d="M193 113L252 73L296 103L263 93L250 106L238 93Z M520 101L560 77L596 102L561 90L548 102L550 92Z" fill="#fff1dfb8"/>}
        <path d="M0 172L100 124L230 174L311 142L427 182L562 126L640 154V230H0Z" fill="#172949"/>
      </>}
      {(snow||name==='forest'||name==='dawn') && <>
        <path d="M0 152Q183 120 328 185T640 149V230H0Z" fill={snow?'#d1eaff':'#123b40'}/>
        {Array.from({length:24},(_,i)=><g key={i} transform={'translate('+((i*97)%646)+' '+(184+18*Math.sin(i))+') scale('+(0.35+(i%6)/7)+')'}>
          <path d="M0-94L-19-52H-10L-27-23H-16L-34 2H34L16-23H27L10-52H19Z" fill={snow?'#27456a':'#092832'}/>
          {snow && <path d="M0-94L-19-52L0-63L19-52Z M-10-52L-27-23L0-35L27-23L10-52L0-47Z" fill="#effaff"/>}
        </g>)}
        <path d="M0 175Q200 207 320 184T640 180V230H0Z" fill={snow?'#7b9ac4':'#0a1e2b'}/>
      </>}
      {name==='sea' && <>
        <rect y="148" width="640" height="82" fill="#096478"/>
        <path d="M110 168L231 136L304 168Z" fill="#123548"/>
        <path d="M217 146L222 78H239L246 146Z" fill="#fff2d6"/>
        <path d="M220 98H241L243 116H218Z M215 78H246L231 64Z" fill="#c94c43"/>
        <path d="M239 84L444 52V117Z" fill="#fff5aa66"/>
        <g className="vista-waves" stroke="#7de4df" fill="none" strokeWidth="3">{[170,188,204].map(y=><path key={y} d={'M-60 '+y+'q30 -12 60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0t60 0'}/>)}</g>
      </>}
      {name==='city' && Array.from({length:22},(_,i)=><g key={i} transform={'translate('+(i*30)+' '+(70+(i*37)%86)+')'}>
        <rect width="32" height="160" fill={i%2?'#1a2043':'#242350'}/>
        {Array.from({length:12},(_,k)=><rect className="vista-star" key={k} x={5+k%3*9} y={9+Math.floor(k/3)*14} width="4" height="6" fill={k%4?'#ffcd81':'#85e2f4'} style={{animationDelay:-(i+k)*.4+'s'}}/>)}
      </g>)}
      {(snow||name==='forest') && Array.from({length:40},(_,i)=><circle key={i} className={snow?'vista-snow':'vista-star'} cx={i*79%640} cy={snow?i*53%215:120+i*31%93} r={1+i%3*.55} fill={snow?'white':'#ffff86'} style={{animationDelay:-i*.6+'s'}}/>)}
    </>}
  </svg>
}
