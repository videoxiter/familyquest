import type {Group} from 'three'
import {green,lime,red,gold,cream,wood,blue,ink,type Kit} from './landKit'
import type {Cue,Land} from '../lib/land'

export function animals(root:Group,{put,group}:Kit){
  const bird=group(root),squirrel=group(root),hedge=group(root)
  put(bird,blue,0,0,0,.26,.23,.33);put(bird,ink,0,.22,.17,.22)
  put(bird,cream,0,.17,.32,.173,.13,.1);put(bird,gold,0,.18,.45,.07,.17,.07,'cone').rotation.x=1.57
  const wings=[-1,1].map(s=>put(bird,0x3569b3,.25*s,0,0,.27,.08,.23))
  const orange=0xe6732a
  put(squirrel,orange,0,.34,0,.32,.41,.26)
  put(squirrel,cream,0,.31,.16,.22,.29,.16)
  put(squirrel,orange,0,.8,.08,.35,.32,.27)
  const tail=put(squirrel,orange,-.37,.57,-.16,.27,.55,.25,'oval',.37)
  put(hedge,wood,0,.25,0,.47,.35,.41)
  for(let i=0;i<9;i++)put(hedge,ink,.44*Math.sin(i*.65),.37+.22*Math.cos(i*.65),-.02,.13,.35,.11,'cone',-i*.65)
  put(hedge,cream,0,.21,.23,.38,.27,.33)
  for(const s of [-1,1]){
    put(bird,cream,s*.11,.27,.35,.043)
    put(squirrel,orange,s*.19,1.08,.04,.113,.34,.11,'cone',-.27*s)
    put(squirrel,ink,s*.14,.83,.33,.045)
    put(hedge,ink,s*.15,.27,.51,.04)
  }
  put(squirrel,ink,0,.7,.36,.056);put(hedge,ink,0,.2,.56,.076)
  const nut=put(squirrel,wood,0,.47,.39,.14,.18,.14)
  const butterflies=[gold,red,blue].map(color=>{
    const g=group(root)
    const petals=[-1,1].map(s=>put(g,color,s*.146,0,0,.16,.204,.044,'oval',-.48*s))
    put(g,ink,0,0,0,.033,.15,.033)
    return {g,petals}
  })
  const lights=Array.from({length:14},()=>put(root,0xfffc74,0,0,0,.066,.066,.066,'oval',0,true))
  const grove=[3.03,5.9].map(x=>{
    const tree=group(root,x,0,4.78)
    put(tree,wood,0,.91,0,.09,1.82,.09,'drum')
    put(tree,green,0,1.99,0,.58,.73,.6)
    return tree
  })
  const flowers=Array.from({length:9},(_,i)=>{
    const g=group(root,2.4+i*.93,0,9.98)
    put(g,green,0,.45,0,.04,.86,.04,'drum')
    put(g,lime,.11,.41,0,.17,.083,.05,'oval',.48)
    put(g,i%2?red:gold,0,.94,0,.168,.17,.13)
    put(g,cream,0,.94,.13,.068)
    return g
  })
  return (sky:Land['sky'],cue:Cue|undefined,t:number,wind:boolean)=>{
    const day=sky.hour>=6&&sky.hour<18
    bird.visible=day||cue==='bird';squirrel.visible=day||cue==='squirrel';hedge.visible=!day||cue==='hedgehog'
    const flight=Math.max(0,Math.sin(.57*t))
    bird.position.set(12+flight*2,2.38+flight*1.35,5.39+flight)
    wings.forEach((w,i)=>w.rotation.z=(i?1:-1)*Math.sin(17*t)*flight)
    squirrel.position.set(13.45+.49*Math.sin(t),.1*Math.abs(Math.sin(t*4)),5.68)
    tail.rotation.z=.47+.23*Math.sin(t*4);nut.position.y=.48+.11*Math.sin(t*6)
    hedge.position.set(6+1.32*Math.sin(.53*t),.05+.035*Math.sin(t*7),6.11)
    hedge.rotation.y=Math.cos(t*.53)*1.12
    butterflies.forEach(({g,petals},i)=>{
      g.visible=cue==='butterfly'||day&&sky.season!==0
      g.position.set(6.4+2.55*Math.cos(t*.81+i*2),1.9+.5*Math.sin(t*2+i),7+.6*Math.sin(t+i))
      petals.forEach((p,j)=>p.rotation.y=(j?1:-1)*Math.sin(15*t+i)*1.18)
    })
    lights.forEach((l,i)=>{
      l.visible=!day||cue==='lights'
      l.position.set(6+3*Math.sin(t*.51+i),1.5+Math.sin(t+i*4),6+Math.cos(i+t*.7))
      l.scale.setScalar(.055+.031*Math.sin(i*3+t*4))
    })
    grove.forEach((g,i)=>g.rotation.z=(wind?.18:.035)*Math.sin(t*2+i))
    flowers.forEach((g,i)=>{g.visible=sky.season!==0||cue==='butterfly';g.rotation.z=(wind?.39:.08)*Math.sin(t*3+i)})
  }
}
