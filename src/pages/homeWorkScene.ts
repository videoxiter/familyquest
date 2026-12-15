import * as T from 'three'
import {changes,upstairs,type Effect} from '../lib/homeWorld'
import type {createPet} from '../components/petModel'

const ivory=0xfff6d5,blue=0x5bddff,navy=0x274876,mint=0x24bba0,
  gold=0xffbe35,rose=0xff4469,wood=0xaf5939,leaf=0x5cc759
const ease=(t:number,a:number,b:number)=>T.MathUtils.smoothstep(t,a,b)

// Камера на время повтора показывает передний край выбранной комнаты.
// Логические координаты зверька и его маршрут остаются в основной сцене.
export function workScene(scene:T.Scene,key:Effect,index:number,count:number,helper?:number){
  const zone=changes[key][0],outside=zone>=5
  const root=new T.Group()
  const x=[0,-6.5,6.5,-6.5,6.5,-5,6.5][zone],y=upstairs(zone)?5:0,z=outside?11.2:3.85
  root.position.set(x,y,z)
  scene.add(root)
  const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(1,18,12),tube=new T.CylinderGeometry(1,1,1,26)
  const paints=new Map<number,T.MeshStandardMaterial>()
  function shape(geo:T.BufferGeometry,c:number,x:number,y:number,z:number,w:number,h:number,d:number,parent:T.Group=root){
    if(!paints.has(c))paints.set(c,new T.MeshStandardMaterial({color:c,roughness:.7}))
    const mesh=new T.Mesh(geo,paints.get(c))
    mesh.position.set(x,y,z);mesh.scale.set(w,h,d);parent.add(mesh)
    return mesh
  }
  const ball=(c:number,x:number,y:number,z:number,r:number,h=r,d=r,g=root)=>shape(sphere,c,x,y,z,r,h,d,g)
  const box=(c:number,x:number,y:number,z:number,w:number,h:number,d:number,g=root)=>shape(cube,c,x,y,z,w,h,d,g)
  const cyl=(c:number,x:number,y:number,z:number,r:number,h:number,g=root)=>shape(tube,c,x,y,z,r,h,r,g)
  function group(){
    const g=new T.Group();root.add(g);return g
  }
  function heart(g:T.Group){
    for(const s of [-1,1])ball(rose,s*.094,0,0,.129,.232,.088,g).rotation.z=-s*.69
  }
  ball(navy,0,-.12,0,2.52,.17,1.56)
  ball(gold,0,-.07,0,2.46,.17,1.52)
  ball(0x337f87,0,-.04,0,2.37,.16,1.44)
  const shadow=ball(0x245364,0,.127,0,.56,.018,.34)
  const thanks=group()
  heart(thanks)
  const sparks=Array.from({length:8},(_,i)=>box(i%2?gold:ivory,0,0,0,.085,.16,.065))
  const grip=new T.Vector3()
  let px=-.68,bend=0,wave=.8,walk=0
  const assist=new T.Vector3()
  const paired=helper!==undefined
  const sideShadow=ball(0x245364,1.55,.127,0,.54,.017,.32)
  sideShadow.visible=paired
  let hx=1.38
  const hz=-.09
  let act:(t:number)=>void
  if(key==='dishes'||key==='laundry'){
    const wash=key==='laundry'
    cyl(navy,.13,.39,.44,.62,.56)
    cyl(mint,.13,.66,.44,.66,.14)
    cyl(blue,.13,.745,.44,.59,.04)
    box(wood,1.35,.35,.25,1.03,.47,.86)
    box(ivory,1.35,.61,.25,1.12,.11,.93)
    const item=group()
    if(wash){
      box(rose,0,0,0,.72,.68,.12,item)
      for(const s of [-1,1])box(rose,s*.39,.18,0,.25,.26,.12,item).rotation.z=-s*.5
      box(gold,0,-.16,.07,.72,.08,.04,item)
    }else{
      ball(ivory,0,0,0,.45,.45,.074,item)
      ball(navy,0,0,.035,.39,.39,.062,item)
      ball(ivory,0,0,.06,.345,.345,.057,item)
      for(const s of [-1,1])box(mint,1.35+s*.32,.8,.55,.09,.35,.12)
    }
    const cloth=box(mint,0,0,0,.34,.36,.069)
    const dirt=ball(wood,.12,.02,.12,.13,.085,.021,item)
    const sponge=box(gold,0,0,0,.3,.19,.16)
    const bubbles=Array.from({length:13},(_,i)=>ball(i%3?ivory:blue,0,0,0,.07))
    act=t=>{
      const rub=Math.sin(t*9),lift=ease(t,2.5,3.55),place=ease(t,3.65,4.85)
      px=-.84+(paired?.14:1.35)*place;wave=.86+.16*rub;bend=.13*(1-lift);walk=Math.sin(place*Math.PI)
      item.position.set(.03+1.32*place, .94+.12*rub*(1-lift)+.59*lift-(wash?.84:.49)*place,.47-.19*place)
      item.rotation.set(-1.57*place*Number(wash),.32*place, .24*rub*(1-lift))
      if(paired){
        const pass=ease(t,2.4,3.8)
        item.position.x=.03+.61*pass+.71*place
        item.position.y-=.32*lift*(1-place)
        hx=1.54-.31*pass+.47*place
        assist.copy(item.position);assist.x+=.23;assist.z+=.12
        if(!wash)assist.y+=.14*rub
      }
      cloth.visible=paired&&!wash&&t>2.42&&t<4.64
      cloth.position.copy(assist);cloth.rotation.z=rub*.31
      if(paired&&wash)item.scale.x=1-.46*place
      dirt.visible=t<2.2
      sponge.visible=t<2.85&&!wash
      sponge.position.set(-.24+.13*rub,item.position.y+.1*Math.cos(t*9),.67)
      if(sponge.visible)grip.copy(sponge.position).x-=.11
      else grip.copy(item.position)
      if(!sponge.visible){grip.x-=.33;grip.y-=.08}
      bubbles.forEach((v,i)=>{
        const u=(t*.95+i*.27)%1
        v.position.set(.09+.45*Math.sin(i*4+u),.78+u*.88,.86+.13*Math.cos(i))
        v.scale.setScalar((1-u)*.13*(1-lift))
      })
    }
  }else if(key==='cleaning'||key==='upstairs'||key==='yard'){
    const broom=group()
    box(wood,0,.68,0,.079,1.28,.08,broom)
    box(rose,0,.21,0,.51,.12,.21,broom)
    for(let i=0;i<7;i++)box(gold,(i-3)*.075,.095,0,.066,.19,.19,broom)
    const vacuum=group()
    vacuum.visible=paired
    box(mint,0,.16,0,.7,.21,.53,vacuum)
    box(navy,.14,.63,0,.095,1.06,.1,vacuum).rotation.z=-.29
    ball(rose,.16,.51,.04,.21,.32,.19,vacuum)
    for(const s of [-1,1])ball(navy,s*.23,.11,.21,.106,.106,.074,vacuum)
    const dust=Array.from({length:10},()=>ball(key==='yard'?gold:wood,0,0,0,.13,.055,.094))
    act=t=>{
      const u=ease(t,0,4.9),swipe=Math.sin(t*6)
      hx=1.65-.91*u
      vacuum.position.set(hx-.39+.09*swipe,.13,.43)
      assist.set(vacuum.position.x+.29,1.1,.37)
      px=-1.38+(paired?.84:1.78)*u;walk=1;wave=.84+swipe*.2;bend=.12
      broom.rotation.z=.36+.42*swipe
      broom.position.set(px+.7+.31*swipe,.17,.48)
      grip.set(-.76*Math.sin(broom.rotation.z),.76*Math.cos(broom.rotation.z),0).add(broom.position)
      dust.forEach((v,i)=>{
        const start=(paired?Math.min(i,9-i)*.163:i*.079)
        const k=ease(u,start,start+.25)
        v.position.set(-.44+.18*i+k*.41,.18+.18*Math.sin(k*Math.PI),.38+.23*Math.cos(i))
        v.visible=k<1
      })
    }
  }else if(key==='garden'){
    const can=group()
    cyl(mint,0,0,0,.31,.52,can)
    cyl(gold,0,.21,0,.325,.075,can)
    box(mint,.43,.075,0,.55,.12,.13,can).rotation.z=.51
    ball(gold,.68,.21,0,.08,.14,.12,can)
    const flower=group()
    flower.position.set(1.09,.61,.29)
    cyl(wood,1.09,.36,.29,.41,.5)
    cyl(rose,1.09,.57,.29,.45,.12)
    cyl(leaf,0,.52,0,.046,1.04,flower)
    for(const s of [-1,1])ball(leaf,s*.17,.46,0,.22,.094,.1,flower).rotation.z=s*.6
    for(let i=0;i<7;i++)ball(rose,.24*Math.sin(i*.898),1.09+.24*Math.cos(i*.898),0,.166,.166,.092,flower)
    ball(gold,0,1.09,.12,.177,.177,.1,flower)
    const drops=Array.from({length:10},()=>ball(blue,0,0,0,.046,.09,.046))
    act=t=>{
      hx=1.52
      assist.set(1.27,.63+.48*ease(t,1.35,4.9),.43)
      const tilt=ease(t,0,1)-ease(t,3.5,4.6)
      wave=.88+.35*tilt
      can.position.set(-.025,1+.34*tilt,.47);can.rotation.z=-tilt*.69
      grip.set(-.3,0,0).applyQuaternion(can.quaternion).add(can.position)
      drops.forEach((v,i)=>{
        const k=(t*2+i*.1)%1
        v.visible=tilt>.88;v.position.set(.64+.46*k,1.07-.43*k*k,.47+.09*Math.sin(i))
      })
      flower.scale.setScalar(.23+.77*ease(t,1.35,4.9))
      flower.rotation.z=.52*(1-ease(t,1,4))
    }
  }else{
    const item=group()
    let end=.91
    if(key==='book'||key==='paper'){
      for(const s of [-1,1])box(wood,1.29+s*.56,.66,.14,.1,1.12,.79)
      box(gold,1.29,.62,.16,1.09,.11,.84)
      box(ivory,0,0,0,.54,.12,.43,item)
      if(key==='book'){
        for(const s of [-1,1])box(rose,0,s*.08,0,.59,.045,.48,item)
        box(rose,-.28,0,0,.06,.2,.48,item)
      }
      end=.78
    }else if(key==='bed'){
      box(wood,1.02,.37,.11,1.77,.5,1.21)
      box(ivory,1.02,.66,.11,1.75,.15,1.19)
      ball(ivory,1.65,.84,.11,.24,.14,.55)
      box(rose,0,0,0,1.31,.13,1.21,item)
      for(const s of [-1,1])box(gold,s*.44,.07,0,.1,.02,1.21,item)
      end=.82
    }else if(key==='home'||key==='family'){
      if(key==='family')heart(item)
      else ball(gold,0,0,0,.26,.32,.26,item)
      cyl(navy,1.29,.6,.22,.12,.99)
      cyl(gold,1.29,1.1,.22,.39,.09)
      end=1.44
    }else{
      const low=key==='pet'||key==='cooking'
      cyl(key==='trash'?navy:mint,1.29,low?.24:.46,.22,.53,low?.25:.69)
      cyl(gold,1.29,low?.37:.8,.22,.56,.09)
      end=low?.53:.96
      if(key==='trash')ball(navy,0,.31,0,.118)
      ball(key==='trash'?navy:key==='toys'||key==='shop'?rose:gold,0,0,0,.313,low?.19:.32,.3,item)
      if(key==='shop')ball(leaf,.06,.32,0,.135,.064,.08,item)
      if(key==='cooking')for(const s of [-1,1])box(ivory,s*.09,.14,.11,.045,.06,.23,item)
    }
    act=t=>{
      const lift=ease(t,.45,1.6),carry=ease(t,1.6,3.6),drop=ease(t,3.6,4.65)
      px=-1.48+1.87*carry;walk=Math.sin(carry*Math.PI);wave=.32+.68*(lift-drop*.49)
      bend=.38*(1-lift)+.14*drop
      item.position.set(-.89+carry*1.52+drop*(key==='bed'?.17:.66),.41+.76*lift+(end-1.17)*drop+.14*Math.sin(drop*Math.PI),.54-.32*drop)
      if(paired){
        const span=key==='bed'?.99:.79
        item.position.x=-.89+1.62*carry+(key==='bed'?.07:.56)*drop
        hx=Math.min(1.84,item.position.x+span+.89*(1-lift))
        px=item.position.x-span
        assist.copy(item.position);assist.x+=key==='bed'?.45:.2
      }
      grip.copy(item.position);grip.x-=key==='bed'?.45:.19
      item.rotation.z=.18*Math.sin(lift*Math.PI)
      if(key==='bed')item.scale.x=.35+.65*drop
    }
  }
  function animate(t:number,pet:ReturnType<typeof createPet>,friend?:ReturnType<typeof createPet>){
    act(Math.min(t,5))
    const cheer=ease(t,5,5.55)
    const jump=cheer*Math.abs(Math.sin((t-5)*5))
    pet.root.position.set(x+px,y+.13+.29*jump,z)
    shadow.position.x=px
    pet.pose(t,.68*(1-cheer),.5*(1-cheer),bend*4,cheer*.82,false,1,t*10,walk*(1-cheer),wave+cheer*.34)
    if(t<4.85&&(!friend||t<3.51||(key!=='dishes'&&key!=='laundry')))pet.reach(grip.add(root.position))
    if(friend){
      friend.root.position.set(x+hx,y+.13+.24*jump,z+hz)
      sideShadow.position.set(hx,.127,hz)
      friend.pose(t,-.85*(1-cheer),-.58,.52,.86*cheer,false,1,t*10,walk*(1-cheer),.9)
      if(t<4.85&&(t>2.23||(key!=='dishes'&&key!=='laundry')))friend.reach(assist.add(root.position))
      if(cheer)friend.clap(t+.22)
    }
    if(cheer)pet.clap(t)
    thanks.position.set(px,2.33+.34*jump,0);thanks.scale.setScalar(cheer)
    sparks.forEach((m,i)=>{
      const a=i*Math.PI/4+t
      m.position.set(px+Math.cos(a)*1.12,1.46+Math.sin(a),.12)
      m.rotation.z=a;m.visible=cheer>0
    })
    return cheer>0?'Спасибо за помощь!':undefined
  }
  return {key,index,count,helper,zone,view:[x,y+1.26,z,paired?5.64:4.9,3.55],animate,dispose(){
    scene.remove(root);cube.dispose();sphere.dispose();tube.dispose();paints.forEach(m=>m.dispose())
  }}
}
