import * as T from 'three'
import {landKit,green,lime,red,gold,cream,wood,blue,ink,snow} from './landKit'
import {animals} from './landAnimals'
import {festival} from './landFestival'
import {parkArt} from './parkArt'
import type {Cue,Land} from '../lib/land'

export function landArt(scene:T.Scene){
  const kit=landKit(),{group,put}=kit
  const inside=group(scene),root=group(scene),park=group(root)
  const drawPark=parkArt(park,kit),wild=animals(root,kit),celebrate=festival(root,inside,kit)
  const fog=new T.FogExp2(0xc9dce2,.017)
  const skyColors=[0x8ddafa,0xaccada,0xacc2d8,0xc9dce2,0x96bfd0,0x8097ac,0x6888a0]
  const crops=Array.from({length:3},(_,i)=>{
    const g=group(root,3.8+2.34*i,.55,8.48)
    put(g,wood,0,.06,0,2.14,.2,.79,'box')
    put(g,0x5d3537,0,.17,0,1.98,.07,.71,'box')
    const stems=Array.from({length:3},(_,j)=>{
      const stem=group(g,(j-1)*.62,.21,0)
      put(stem,green,0,.29,0,.04,.57,.04,'drum')
      for(const s of [-1,1])put(stem,lime,s*.12,.34,0,.118,.24,.1,'oval',-s*.68)
      const fruit=put(stem,gold,0,.59,.08,.17)
      return {stem,fruit}
    })
    return (p:Land['plots'][number],t:number)=>{
      g.visible=!!p
      if(!p)return
      stems.forEach(({stem,fruit},j)=>{
        stem.scale.y=.15+p.stage*.23;stem.rotation.z=.095*Math.sin(t*2+j)
        fruit.visible=p.stage>=3
        fruit.scale.set(.18,p.seed===0?.31:.18,.18)
        fruit.material=fruitColors[p.stage===3?3:p.seed]
      })
    }
  })
  const fruitColors=[0xf28231,red,gold,cream].map(color=>new T.MeshStandardMaterial({color}))
  const ponds=[-1.6,.4,6].map((x,i)=>put(root,0x77c5e1,x,.103,i===2?6.48:6.41,1.35,.032,.87))
  const banks=Array.from({length:12},(_,i)=>put(root,snow,-10.25+i*1.82,.14,10.05,.94,.33,.41))
  const tracks=Array.from({length:24},()=>put(root,0x82a1b7,0,0,0,.09,.024,.154))
  const marks:number[]=[]
  let index=0
  const props=Array.from({length:4},(_,i)=>{
    const hand=group(scene),umbrella=group(hand),shovel=group(hand),can=group(hand)
    put(umbrella,ink,.5,1.67,0,.035,1.86,.035,'drum')
    put(umbrella,i%2?gold:red,0,2.72,0,1.05,.57,1.05,'cone')
    put(umbrella,cream,0,3.03,0,.081)
    put(shovel,wood,0,.72,0,.054,1.34,.054,'drum')
    put(shovel,blue,0,.15,0,.55,.44,.12,'box')
    put(can,green,0,0,0,.22,.46,.22,'drum')
    put(can,green,.24,.04,0,.065,.51,.065,'drum',-.85)
    const drops=Array.from({length:5},()=>put(can,blue,0,0,0,.042))
    const gift=put(hand,i%2?red:gold,0,.82,.59,.42,.42,.4,'box')
    const glow=put(hand,gold,0,1.29,.71,.127,.127,.127,'oval',0,true)
    const splash=Array.from({length:5},()=>put(hand,blue,0,0,0,.061))
    return {hand,umbrella,shovel,can,drops,gift,glow,splash}
  })
  const head=group(root,-1.45,0,5.76)
  for(let i=0;i<3;i++)put(head,snow,0,.5+i*.69,0,.55-i*.09)
  for(const s of [-1,1])put(head,ink,s*.12,1.95,.32,.045)
  put(head,0xff842e,0,1.85,.45,.065,.38,.065,'cone').rotation.x=1.57
  const clouds=Array.from({length:6},()=>{
    const g=group(root,0,12,-4)
    for(let j=0;j<3;j++)put(g,0xe2e7ec,(j-1)*1.24,j===1?.4:0,0,1.64,.8,.88)
    return g
  })
  const rain=Array.from({length:65},()=>put(root,0xabcff5,0,0,0,.026,.23,.026))
  const groundSnow=Array.from({length:5},(_,i)=>put(root,snow,-6.8+i*2.7,.1,6.99,1.62,.14,.53))
  return {
    draw(land:Land|undefined,t:number,offset:number,zone:number,cue:Cue|undefined,
         actors:{pet:{root:T.Object3D}}[],moving:boolean[],weather:boolean,calendar:boolean,parkView:boolean,film:boolean){
      const on=!!land&&!film
      inside.visible=on;root.visible=on&&(zone===0||zone===5||zone===6||zone===7||zone>=13)
      scene.fog=null
      props.forEach(p=>p.hand.visible=false)
      if(!on||!land)return
      const sky=land.sky,w=weather&&calendar?sky.weather:0
      root.position.z=offset
      const night=sky.hour<6||sky.hour>=21
      ;(scene.background as T.Color).setHex(night?0x152340:sky.hour>=18?0xaa7190:skyColors[w])
      if(w===3&&root.visible)scene.fog=fog
      park.visible=parkView||cue==='park'||zone===0
      if(park.visible)drawPark(land,t)
      wild(sky,cue,t,w===4)
      celebrate(land,cue,t,zone)
      crops.forEach((draw,i)=>draw(land.plots[i],t))
      const wet=w===6||weather&&calendar&&sky.previous===6
      const snowy=w===2||weather&&calendar&&sky.previous===2
      ponds.forEach((p,i)=>{
        p.visible=wet||cue==='splash'
        p.scale.x=cue==='splash'?1.66:.46+1.1*(w===6?sky.phase:1-sky.phase)
        p.scale.z=.66+.16*Math.sin(i+t)
      })
      const level=w===2?sky.phase:1-sky.phase
      banks.forEach((b,i)=>{b.visible=snowy;b.scale.y=.15+level*(.37+.11*Math.sin(i))})
      groundSnow.forEach((g,i)=>{g.visible=snowy;g.scale.y=.04+level*.24*(cue==='shovel'&&i>=1&&i<=3?.15:1)})
      clouds.forEach((g,i)=>{g.visible=[1,4,5,6].includes(w);g.position.x=((t*(w===4?1.9:.27)+i*8)%48)-24})
      rain.forEach((drop,i)=>{
        drop.visible=w===6
        if(drop.visible)drop.position.set(Math.sin(31*i)*18+.31*Math.sin(t+i),12-(i*.86+t*8)%12,3+i%8)
      })
      head.visible=cue==='snowman'
      head.scale.setScalar(.41+.59*((t%8)/8))
      actors.forEach(({pet},i)=>{
        const pos=pet.root.position
        const {hand,umbrella,shovel,can,drops,gift,glow,splash}=props[i]
        hand.visible=!!cue&&pet.root.visible
        hand.position.copy(pos)
        umbrella.visible=cue==='umbrella'
        umbrella.rotation.z=.08*Math.sin(t*3+i)
        shovel.visible=cue==='shovel';shovel.position.set(.56,.05,.54+.41*Math.sin(t*4+i));shovel.rotation.x=-.48+.38*Math.cos(t*4+i)
        can.visible=cue==='tend';can.position.set(.43,.88,.57);can.rotation.z=-.66+.26*Math.sin(t*3+i)
        drops.forEach((d,j)=>{const a=(t*2+j*.2)%1;d.position.set(.47+.61*a,.14-.56*a*a,.36*a)})
        gift.visible=cue==='gifts'||cue==='table'||cue==='park'
        glow.visible=cue==='garland'||cue==='tree'||cue==='facade'||cue==='toast'||cue==='lights'||cue==='fire'
        glow.position.y=1.25+.36*Math.sin(4*t+i)
        splash.forEach((d,j)=>{
          d.visible=cue==='splash'
          const a=(t*1.27+j*.08)%1
          d.position.set(Math.cos(j*2.4)*a,.77*Math.sin(a*Math.PI),Math.sin(j*2.4)*a)
        })
        if(moving[i]&&snowy&&pos.z>3+offset&&(!marks[i]||Math.abs(t-marks[i])>.21)){
          marks[i]=t
          const p=tracks[index++%tracks.length]
          p.position.set(pos.x+(index%2?.13:-.13),.125,pos.z-offset)
          p.userData.at=t
        }
      })
      tracks.forEach(p=>p.visible=snowy&&Math.abs(t-p.userData.at)<12)
    },
    dispose(){scene.fog=null;scene.remove(inside,root,...props.map(p=>p.hand));kit.dispose();fruitColors.forEach(m=>m.dispose())}
  }
}
