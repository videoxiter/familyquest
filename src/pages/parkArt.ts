import type {Group,Object3D} from 'three'
import {site,type Land} from '../lib/land'
import {green,lime,red,gold,cream,wood,blue,ink,type Kit} from './landKit'

export function parkArt(parent:Group,{put,group}:Kit){
  const base=group(parent,-27.1,0,6.6)
  put(base,0x83b96a,0,-.17,0,16.3,.33,11.3,'box')
  put(base,0xe7bd85,0,.01,0,16,.04,1.22,'box')
  const sites=Array.from({length:8},(_,i)=>{
    const {x,z}=site(i),pad=group(parent,x,0,z),g=group(pad)
    put(pad,0x689855,0,.04,0,1.81,.06,1.76,'drum')
    const water=()=>put(g,blue,0,.23,0,1.52,.1,1.38,'drum')
    const movers:Object3D[]=[]
    if(i===0){
      water()
      for(let j=0;j<3;j++){
        const fish=group(g,0,.36,0);movers.push(fish)
        put(fish,j?gold:red,0,0,0,.29,.12,.15)
        put(fish,red,-.29,0,0,.15,.26,.12,'cone',-Math.PI/2)
        put(fish,ink,.14,.08,.07,.039)
      }
    }else if(i===1){
      water()
      for(let j=-4;j<=4;j++){
        const y=.86-j*j*.028
        put(g,wood,j*.37,y,0,.37,.14,1.3,'box',-.14*j)
        for(const s of [-1,1]){
          put(g,red,j*.37,y+.52,s*.58,.4,.1,.1,'box',-.14*j)
          if(j%2===0)put(g,cream,j*.37,y+.25,s*.58,.08,.56,.08,'box')
        }
      }
    }else if(i===2){
      put(g,wood,0,.66,0,2.9,1.16,1.54,'box')
      put(g,cream,0,1.32,0,3.21,.2,1.73,'box')
      for(const s of [-1,1])put(g,wood,s*1.35,1.8,-.52,.14,2,.14,'box')
      for(let j=-3;j<=3;j++)put(g,j%2?red:cream,j*.46,2.64,0,.46,.25,2,'box')
      put(g,green,.5,1.63,.18,.48,.45,.48,'drum');put(g,gold,.5,1.9,.18,.51,.1,.51,'drum')
    }else if(i===3){
      put(g,cream,0,.35,0,1.72,.56,1.55,'drum')
      put(g,blue,0,.65,0,1.5,.04,1.35,'drum')
      movers.push(put(g,red,.32,.82,0,.34))
      for(const s of [-1,1])put(g,ink,-1,.78,s*.36,.055,.95,.055,'drum')
    }else if(i===4){
      for(const s of [-1,1])put(g,green,s*1.28,1.27,0,.16,2.51,.19,'box')
      put(g,gold,0,2.58,0,3,.18,.24,'box')
      const seat=group(g,0,2.49,0);movers.push(seat)
      for(const s of [-1,1])put(seat,cream,s*.53,-.94,0,.06,1.88,.06,'drum')
      put(seat,red,0,-1.89,0,1.33,.16,.69,'box')
    }else if(i===5){
      water();put(g,cream,0,.81,0,.27,1.42,.27,'drum');put(g,cream,0,1.5,0,.87,.15,.87,'drum')
      for(let k=0;k<16;k++)movers.push(put(g,blue,0,0,0,.077,.16,.077))
    }else if(i===6){
      for(const s of [-1,1]){
        put(g,wood,s,1,-.33,.17,2,.17,'drum')
        put(g,lime,s,2,-.33,.86,1.06,.76)
        put(g,wood,s*.61,.37,.8,.13,.69,.14,'box')
      }
      put(g,gold,0,.7,.8,1.72,.14,.57,'box')
      put(g,gold,0,1.05,.55,1.72,.43,.12,'box')
    }else{
      put(g,cream,0,.85,0,1.38,1.54,1.38,'drum')
      put(g,0x535da7,0,1.62,0,1.42,1.29,1.42)
      put(g,ink,0,.69,1.34,.53,1.14,.12,'box')
      const scope=group(g,0,2.23,.7);movers.push(scope)
      put(scope,ink,.66,.56,0,.28,2.26,.28,'drum',-.86)
      put(scope,gold,1.46,1.25,0,.36,.25,.36,'drum',-.86)
    }
    return (land:Land,t:number)=>{
      const done=land.completed.includes(i)
      g.visible=done||land.project===i
      if(!g.visible)return
      g.scale.y=done?1:.13+.84*land.points/16
      movers.forEach((m,j)=>{
        const a=t+j*2.09
        if(i===0){m.position.set(Math.sin(a),.34,Math.cos(a)*.84);m.rotation.y=a}
        if(i===3)m.position.y=.84+.08*Math.sin(2*t)
        if(i===4)m.rotation.x=.59*Math.sin(2.2*t)
        if(i===5){const p=(t*1.2+j/16)%1;m.position.set(Math.cos(j*2.4)*p*1.36,1.58+3.4*p-4.67*p*p,Math.sin(j*2.4)*p*1.36)}
        if(i===7)m.rotation.y=.51*Math.sin(t*.43)
      })
    }
  })
  return (land:Land,t:number)=>sites.forEach(draw=>draw(land,t))
}
