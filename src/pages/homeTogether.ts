import {seat,type Stop} from '../lib/exploreLayout'
import * as T from 'three'
import {wingCenters} from '../lib/homeWorld'
import type {createPet} from '../components/petModel'

type Pet=ReturnType<typeof createPet>
const red=0xef4968,cream=0xfff0ce,navy=0x38334d,green=0x31a886,gold=0xffbe38,blue=0x70dcff
const colors=[red,cream,navy,green,gold,blue]
export function togetherArt(scene:T.Scene){
  const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(1,14,9)
  const palette=new Map<number,T.MeshStandardMaterial>()
  const pool:T.Mesh[]=[]
  let used=0
  function shape(c:number,x:number,y:number,z:number,w:number,h:number,d:number,round=false,r=0){
    if(!palette.has(c))palette.set(c,new T.MeshStandardMaterial({color:c}))
    const geo=round?sphere:cube
    let m=pool[used++]
    if(!m){m=new T.Mesh(geo,palette.get(c));pool.push(m);scene.add(m)}
    m.visible=true;m.geometry=geo;m.material=palette.get(c)!
    m.scale.set(w,h,d);m.position.set(x,y,z);m.rotation.z=r
    return m.position
  }
  function clear(){while(used)pool[--used].visible=false}
  function solo(pet:Pet,zone:number,t:number,i:number){
    const {x,y,z}=pet.root.position
    const bob=Math.sin(t*5+i),high=y+.86+.065*bob
    const hand=(v:T.Vector3)=>pet.reach(v)
    switch(zone){
      case 8:
        hand(shape(blue,x,y+.51,z+.46,.67,.22,.21,false,.37*bob))
        break
      case 9:
        hand(shape(red,x,high,z+.48,.67,.49,.09,false,bob*.17))
        shape(cream,x,high-.12,z+.54,.65,.08,.04,false,bob*.17)
        break
      case 10:{
        const pos=x+.17*bob
        hand(shape(green,pos,high,z+.56,.12,.55,.09,false,-.22))
        shape(cream,pos+.08,high+.29,z+.56,.21,.17,.12)
        for(let j=0;j<4;j++)shape(blue,pos+.18*Math.sin(t*3+j),high+.32+(t*.73+j*.14)%.64,z+.67,.05,.05,.05,true)
        break
      }
      case 11:
        for(const s of [-1,1]){
          shape(red,x+s*.215,high,z+.59,.46,.51,.08,false,s*.19)
          shape(cream,x+s*.215,high+.04,z+.65,.393,.43,.045,false,s*.19)
          for(let j=0;j<3;j++)shape(navy,x+s*.215,high-.05+j*.09,z+.68,.25,.018,.02,false,s*.19)
        }
        hand(new T.Vector3(x,high,z+.49))
        break
      case 12:case 14:
        hand(shape(red,x,high,z+.52,.198,.206,.19,true))
        shape(green,x+.1,high+.19,z+.52,.117,.059,.054,true,.5)
        break
      case 13:case 2:
        hand(shape(gold,x,high+.14*bob,z+.52,.39,.39,.36))
        shape(navy,x,high+.204+.14*bob,z+.52,.16,.017,.14,true)
        for(let j=0;j<3;j++)shape(cream,x+.09*Math.sin(t*4+j),high+.23+(t*.45+j*.2)%.6,z+.57,.035,.063,.034,true)
        break
      case 1:
        hand(shape(red,x,high,z+.41,.26,.26,.26,true))
        break
      case 6:case 7:
        hand(shape(blue,x,high,z+.45,.45,.39,.36,false,-.44))
        shape(blue,x+.25,high+.09,z+.51,.39,.09,.11,false,.25)
        for(let j=0;j<4;j++){
          const u=(t*1.1+j*.25)%1
          shape(blue,x+.46+.21*u,high+.14-u*u*.9,z+.52,.046,.071,.04,true)
        }
    }
  }
  function meeting(kind:number,group:Pet[],t:number){
    const [first,second]=group
    const {x,y,z}=first.root.position
    const offset=Math.sin(t*4)*.06
    if(kind===5){
      for(let j=0;j<27;j++){
        const a=t*1.42+j
        shape(colors[j%6],6.42+3.65*Math.sin(j*8.13),4.3-(a%4),2.18,.086,.2,.08,false,a*3)
      }
      return
    }
    if(!second)return
    const b=second.root.position
    const cx=(x+b.x)*.5
    const face=(pet:Pet,side:number)=>pet.pose(t,side*1.18,.12*side,.35,.21,false,1,t*8,kind===1?.79:0,.75)
    face(first,1);face(second,-1)
    if(kind===9){
      const h=y+.78
      shape(navy,cx,h-.43,z+.29,.16,.75,.19)
      shape(0xc78244,cx,h-.08,z+.29,1.19,.13,.83)
      shape(red,cx,h+.07,z+.29,.51,.28,.39,true)
      shape(gold,cx,h+.23,z+.29,.45,.05,.33,true)
      for(let j=0;j<4;j++){
        const f=(t*.65+j*.25)%1
        shape(cream,cx+.18*Math.sin(t*4+j),h+.28+f*.82,z+.29,.035,.075,.035,true)
      }
      const u=T.MathUtils.smoothstep(t,1.6,4.7)-T.MathUtils.smoothstep(t,5.8,7.5)
      const sx=cx-.16+.72*u+.13*Math.cos(t*6)*(1-u),sy=h+.32+Math.sin(Math.PI*u)*.41+.04*u
      const spoon=shape(cream,sx,sy,z+.48,.147,.05,.114,true)
      shape(gold,sx,sy+.048,z+.48,.1,.036,.088,true)
      shape(0x935039,sx-.17,sy+.09,z+.48,.44,.066,.06,false,-.44)
      first.reach(spoon);second.reach(new T.Vector3(cx+.48,h+.13,z+.33))
      if(t>5.2)second.clap(t)
    }else if(kind===10){
      const f=(t%3.75)/3.75,u=T.MathUtils.smoothstep(f,.29,.7)
      const sx=cx-.44+.88*u,h=y+.85+.07*Math.sin(t*7)
      const plate=shape(blue,sx,h,z+.39,.36,.36,.071,true)
      shape(cream,sx,h,z+.45,.29,.29,.055,true)
      if(f<.6)first.reach(plate)
      if(f>.4)second.reach(plate)
      const cloth=shape(f<.5?gold:green,sx+.15*Math.sin(t*8),h+.13*Math.cos(t*8),z+.53,.26,.18,.11,false,t*3)
      if(f<.5){
        first.reach(cloth)
        for(let j=0;j<6;j++){
          const r=(t+j*.2)%1
          shape(blue,sx+.3*Math.sin(j*3),h+.56*r,z+.49,.055,.055,.055,true)
        }
      }else second.reach(cloth)
    }else if(kind===11){
      const h=y+1.01
      shape(0x93492b,cx,h,z+.26,1.22,1.01,.11)
      shape(cream,cx,h,z+.33,1.11,.9,.05)
      for(let j=0;j<Math.min(16,Math.floor(t*4));j++){
        const a=j*Math.PI/8
        shape(gold,cx+.29*Math.sin(a),h+.29*Math.cos(a),z+.38,.038,.12,.028,false,-a)
      }
      shape(gold,cx,h,z+.39,.17,.17,.04,true)
      for(const side of [-1,1]){
        const a=t*3+side
        const pen=shape(side<0?red:blue,cx+side*.24+.17*Math.sin(a),h+.24*Math.cos(a),z+.49,.07,.45,.07,false,side*.5)
        ;(side<0?first:second).reach(pen)
      }
    }else if(kind===12){
      const u=T.MathUtils.smoothstep(t,.3,2)-T.MathUtils.smoothstep(t,6,7.5)
      first.root.position.x+=u*.28;second.root.position.x-=u*.28
      if(t<2)second.pose(t,-1,0,1.1,0,false,1)
      const paw=new T.Vector3(cx,y+.87+offset,z+.21)
      first.reach(paw);second.reach(paw)
      if(u>.6)for(let j=0;j<3;j++){
        const f=(t*.53+j/3)%1
        for(const side of [-1,1])shape(red,cx+side*.085+.17*Math.sin(f*5),y+1.53+f,z+.22,.106,.181,.07,true,-side*.65)
      }
    }else if(kind===6){
      const h=y+.78+offset
      const bowl=shape(red,cx,h,z+.19,.59,.32,.5,true)
      shape(cream,cx,h+.15,z+.21,.52,.161,.46,true)
      for(let j=0;j<5;j++)shape(gold,cx+.33*Math.sin(j+t*4),h+.3,z+.22+.23*Math.cos(j+t*4),.065,.043,.063,true)
      const spoon=shape(0xad6834,cx+.1+.17*Math.sin(t*5),h+.53,z+.26,.082,.75,.084,false,-.47+.4*Math.sin(t*5))
      first.reach(bowl.clone().add(new T.Vector3(-.44,0,0)))
      second.reach(spoon)
    }else if(kind===7){
      for(const s of [-1,1])shape(navy,cx+1.93*s,1.08,z-.21,.08,2.1,.08)
      shape(cream,cx,1.96,z-.21,3.91,.039,.041)
      const u=T.MathUtils.smoothstep(t,1,4.6)
      const h=.55+u*1.44
      shape(blue,cx,h-.43,z-.14,1.24,.89,.09,false,offset*(1-u))
      for(const s of [-1,1]){
        const end=shape(gold,cx+.51*s,h-.063,z-.08,.093,.239,.14)
        if(u<.77)(s<0?first:second).reach(end)
        else (s<0?first:second).clap(t)
      }
    }else if(kind===8){
      const u=T.MathUtils.smoothstep(t,1.4,4.8)
      const xx=x+.57+(b.x-x-1.14)*u
      const apple=shape(red,xx,y+.92+offset,z+.19,.21,.23,.21,true)
      shape(green,xx+.083,y+1.15+offset,z+.19,.11,.053,.051,true,.42)
      if(u<.63)first.reach(apple)
      if(u>.37)second.reach(apple)
    }else if(kind===0){
      const u=(1-Math.cos(t*2.9))/2
      const ball=shape(red,x+.52+(b.x-x-1.04)*u,y+.83+3*u*(1-u),z+.21,.24,.24,.24,true)
      if(u<.19)first.reach(ball)
      if(u>.81)second.reach(ball)
    }else if(kind===1){
      const dx=.62*Math.sin(t*1.13)
      first.root.position.x+=dx;second.root.position.x+=dx
      const h=y+.78+offset
      shape(0xbb653b,cx+dx,h,z+.19,1.04,.47,.74)
      for(let j=0;j<4;j++)shape(j%2?gold:red,cx+dx-.38+j*.25,h+.29,z+.21,.16,.177,.16,true)
      for(const s of [-1,1]){
        const end=shape(gold,cx+dx+s*.57,h+.16,z+.19,.19,.12,.54)
        ;(s===-1?first:second).reach(end)
      }
    }else if(kind===2){
      first.pose(t,.18,0,0,0,true,1)
      const u=T.MathUtils.smoothstep(t,.3,3.8)
      const v=shape(blue,b.x-.53-(b.x-x-.53)*u,y+.81+.34*Math.sin(u*Math.PI)-.29*u,z+.42,1.1,.83,.31,false,.11)
      if(u<.6)second.reach(v)
      shape(cream,x,y+.62,z+.59,1.08*u,.12,.05)
    }else if(kind===3){
      const v=shape(gold,cx,y+.84,z+.32,1.27,.1,.76)
      shape(cream,cx+.21*Math.cos(t*3),y+.95,z+.32,.53,.06,.71,false,Math.sin(t*3)*1.1)
      first.reach(v.clone().addScalar(-.22))
      second.reach(new T.Vector3(cx+.35,y+.89,z+.3))
    }else{
      const k=(1+Math.cos(t*4))/2
      first.root.position.x+=.22*k;second.root.position.x-=.22*k
      const tap=new T.Vector3(cx,y+.94+.27*k,z+.28)
      first.reach(tap);second.reach(tap)
      if(k>.73)for(const side of [-1,1])shape(red,cx+side*.13,y+1.93+offset,z,.16,.29,.12,true,-side*.67)
    }
  }
  function explore(pet:Pet,stop:Stop,t:number){
    const {kind,turn}=stop
    const p=pet.root.position
    const angle=turn*Math.PI/2,dx=Math.sin(angle),dz=Math.cos(angle)
    const phase=Math.min(1,t/.8,(6-t)/.8)
    const bob=Math.sin(t*4)
    if(seat(kind)){
      const cushion=kind===6||kind===15
      const u=phase*phase*(3-2*phase)
      p.x+=dx*1.93*u;p.z+=dz*1.93*u
      p.y+=(cushion?.57:kind===7?.65:.78)*u+Math.sin(phase*Math.PI)*.82
      pet.pose(t,angle+Math.PI*u,0,0,.2,cushion&&phase===1,1)
      return
    }
    const floor=p.y
    p.x+=dx*.42*phase;p.z+=dz*.42*phase
    pet.pose(t,kind===0?Math.sin(t*2)*1.6:angle,.3*bob,0,.26,false,1,0,0,.48)
    const prop=(color:number,d:number,h:number,size:number,side=0)=>
      shape(color,p.x+dx*d+dz*side,floor+h,p.z+dz*d-dx*side,size,size,size,true)
    switch(kind){
      case 2:case 3:{
        const book=kind===3,h=floor+.88+.1*bob
        const mesh=shape(book?red:gold,p.x+dx*.53,h,p.z+dz*.53,book?.73:.33,book?.46:.34,book?.12:.33)
        pet.reach(mesh)
        if(book)shape(cream,mesh.x,h+.22,mesh.z,.64,.06,.1)
        else for(let j=0;j<3;j++)prop(cream,.53,1.14+(t+j/3)%.73,.04,.06*bob)
        break
      }
      case 4:case 8:case 9:{
        const fountain=kind===9
        if(!fountain)pet.reach(prop(blue,.55,.98+.11*bob,.24))
        for(let j=0;j<7;j++){
          const u=(t*1.3+j/7)%1
          const drop=prop(blue,fountain?1.52-u:.68+u*.88,1.03+.94*u*(1-u)-.33*u,.055,.16*Math.sin(j))
          if(fountain&&j===0)pet.reach(drop)
        }
        break
      }
      case 5:case 11:
        pet.reach(prop(gold,.69,1+.17*bob,.08))
        for(let j=0;j<7;j++)prop(gold,1.58+.59*Math.sin(j+t),2+.45*Math.cos(j+t),.064+.025*bob,.56*Math.cos(j+t))
        break
      case 10:
        pet.reach(prop(0x935039,.56,.81+Math.abs(bob)*.98,.16))
        break
      case 12:p.y+=.61*Math.abs(bob);break
      default:pet.clap(t)
    }
  }
  function playOutside(a:Pet,b:Pet,t:number,jumping:boolean){
    const p=a.root.position,q=b.root.position
    const yaw=Math.atan2(q.x-p.x,q.z-p.z)
    for(const [j,pet] of [a,b].entries()){
      const bounce=Math.max(0,Math.sin(t*4+j*Math.PI))
      pet.pose(t,yaw+j*Math.PI,0,0,.58,false,1,0,0,bounce)
      if(jumping){pet.root.position.y+=bounce*.71;pet.clap(t)}
    }
    if(jumping)return
    const u=(1-Math.cos(t*Math.PI))/2
    const k=.23+.54*u
    const ball=shape(red,p.x+(q.x-p.x)*k,p.y+.83+3.8*u*(1-u),p.z+(q.z-p.z)*k,.22,.22,.22,true)
    if(u<.23)a.reach(ball)
    if(u>.77)b.reach(ball)
  }
  return {clear,solo,meeting,explore,playOutside,dispose(){
    pool.forEach(m=>scene.remove(m));palette.forEach(m=>m.dispose());cube.dispose();sphere.dispose()
  }}
}

export function pairedSpot(zone:number,slot:number):[number,number,number]{
  const x=zone>=8?wingCenters[zone-8]:zone===1?-6.5:6.5
  return [x+(slot-.5)*(zone===12?2.16:zone===1?1.77:2.22),zone===4||zone===11?5:0,zone===14?7.4:1.55]
}
