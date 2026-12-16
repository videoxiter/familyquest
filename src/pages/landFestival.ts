import type {Group} from 'three'
import {green,red,gold,cream,wood,blue,type Kit} from './landKit'
import type {Cue,Land} from '../lib/land'

export function festival(root:Group,inside:Group,{put,group}:Kit){
  const tree=group(root,-5.03,0,5.75),gifts=group(root,-5,0,6.52),table=group(inside)
  const palette=[gold,red,blue,cream]
  put(tree,wood,0,.61,0,.22,1.22,.22,'drum')
  for(let i=0;i<3;i++)put(tree,green,0,1.61+i*.97,0,1.41-i*.25,2.24,1.41-i*.25,'cone')
  for(let j=0;j<5;j++)put(tree,gold,Math.sin(j*1.257)*.17,4.7+Math.cos(j*1.257)*.17,0,.15,.46,.12,'cone',-j*1.257,true)
  const bulbs=Array.from({length:24},(_,j)=>{
    const a=j*2.39,y=1+j*.126,r=1.46-j*.039
    return put(tree,palette[j%4],r*Math.cos(a),y,r*Math.sin(a),.105,.105,.105,'oval',0,true)
  })
  const trim=Array.from({length:32},(_,i)=>put(inside,palette[i%4],-10.3+i*.66,9.43-.43*Math.abs(Math.sin(i*.4)),3.16,.145,.145,.145,'oval',0,true))
  for(let j=0;j<4;j++){
    const x=(j-1.5)*.57
    put(gifts,palette[j],x,.32,0,.53,.58,.54,'box')
    put(gifts,cream,x,.32,0,.09,.63,.58,'box')
    put(gifts,gold,x,.65,0,.14,.08,.08)
    put(table,red,5.26+j*.94,1.41,.2,.26,.17,.23)
    put(table,green,5.26+j*.94,1.56,.2,.13,.06,.09)
    put(table,gold,5.26+j*.94,1.51,-.27,.12,.48,.12,'drum')
  }
  const rockets=Array.from({length:3},(_,j)=>{
    const burst=group(root,-6+j*3.35,4.25+(j%2)*1.25,4.84)
    const sparks=Array.from({length:16},(_,i)=>put(burst,palette[(i+j)%4],0,0,0,.085,.18,.085,'oval',-i*Math.PI/8,true))
    return {burst,sparks}
  })
  return (land:Land,cue:Cue|undefined,t:number,zone:number)=>{
    const step=land.sky.newyear?7:land.festive
    const winter=land.sky.season===0||!!cue&&['tree','garland','gifts','toast','salute','facade','table'].includes(cue)
    tree.visible=winter&&step>=2;gifts.visible=winter&&step>=5;table.visible=winter&&step>=4
    bulbs.forEach((b,j)=>{b.visible=step>=3;b.scale.setScalar(.107+.025*Math.sin(t*3+j))})
    trim.forEach((b,j)=>{b.visible=step>=1&&winter;b.scale.setScalar(.156+.037*Math.cos(t*3+j))})
    rockets.forEach(({burst,sparks},j)=>{
      burst.visible=cue==='salute'
      burst.position.y=(zone===0?11.2:3.71)+(j%2)*.61
      const u=(t*.46+j/3)%1
      sparks.forEach((s,i)=>{
        const a=i*Math.PI/8,r=2.2*(1-(1-u)**3)
        s.position.set(r*Math.sin(a),r*Math.cos(a)-1.65*u*u,.24*Math.sin(i))
        s.scale.set(.09*(1-u),.23*(1-u),.09)
      })
    })
  }
}
