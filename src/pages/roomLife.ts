import { distance, freeSpot, pass, route, type Block, type Spot } from '../lib/roomPath'
import { names } from './Cabin'
import { pals } from '../components/Animal'
import type { createPet, Species } from '../components/petModel'
import type { interior } from './interior'
import type { Mesh } from 'three'

type Room=ReturnType<typeof interior>
type Pet=ReturnType<typeof createPet>
const verbs=['греет лапки у огня','устраивается в кресле','поливает цветок','зажигает торшер','выбирает книжку','сверяет время','дремлет на подушке','играет с мишкой','любуётся кубком']
const favorite:Record<Species,number>={fox:0,cat:1,rabbit:7,owl:4,penguin:6,squirrel:2}
const label=(s:Species)=>s==='fox'?'Искра':pals[s][0]
const partnerName=(s:Species)=>s==='fox'?'Искра':label(s).toLowerCase()
const wall=(id:number)=>[4,5,8].includes(id)
const clamp=(v:number)=>Math.max(0,Math.min(1,v))
const face=(a:Spot,b:Spot)=>Math.atan2(b.x-a.x,b.z-a.z)
const circle=(p:Spot,radius:number):Block=>({x:p.x,z:p.z,radius})

export function roomLife(room:Room,actors:Pet[],pads:Mesh[],kinds:Species[],winter:boolean,birthday:boolean,night:boolean,say:(s:string)=>void){
  const blocks:Block[]=[{x:0,z:-2.36,radius:2}]
  if(winter)blocks.push({x:3.33,z:-1.55,radius:2.28})
  if(birthday)blocks.push({x:0,z:2.86,radius:1.04})
  const targets=new Map<number,Spot>([[0,{x:0,z:-1.94}]])
  for(const [id,g] of room.furniture){
    targets.set(id,g.position)
    if(!wall(id))blocks.push(circle(g.position,id===1?1.49:id===6?1.11:.99))
  }
  const spots:Spot[]=[]
  const obstacles=(i:number)=>blocks.concat(spots.flatMap((p,j)=>j===i?[]:[circle(p,i===0||j===0?1.57:1.36)]))
  const bodies=actors.map((pet,i)=>{
    const p=freeSpot(pet.root.position,obstacles(i))
    spots.push(p)
    return {yaw:-p.x*.15,step:0,speed:0}
  })
  const ids=[...targets.keys()]
  let active=0,partner=0,round=0,turn=0,visitCount=0,elapsed=0,previous=0
  let mode:'idle'|'walk'|'visit'|'ball'|'greet'='idle'
  let target=-1,path:Spot[]=[],awake=!night
  let held=false,meeting=false
  const pause=()=>{mode='idle';path=[];elapsed=0;target=-1;meeting=false;awake=!night}
  function play(){
    if(held)return
    pause();awake=true;mode='ball'
    active=turn++%actors.length
    partner=(active+1)%actors.length
    say(actors.length===1?'Искра подбрасывает мячик':label(kinds[active])+' и '+partnerName(kinds[partner])+' играют в мяч')
  }
  function meet(){
    if(held||actors.length<2)return
    pause();awake=true;meeting=true
    active=turn++%actors.length
    partner=(active+1)%actors.length
    path=route(spots[active],spots[partner],obstacles(active))
    mode='walk'
    say(label(kinds[active])+' зовёт друга на встречу')
  }
  function visit(id:number){
    if(held)return
    pause();awake=true;target=id
    const dest=targets.get(id)!
    active=kinds.findIndex(k=>favorite[k]===id)
    if(active<0)active=spots.reduce((a,p,i)=>distance(p,dest)<distance(spots[a],dest)?i:a,0)
    path=route(spots[active],dest,obstacles(active))
    // Prefer a neighbour with an open route if furniture blocks the favourite.
    for(let i=0;i<spots.length;i++){
      const before=distance(path.at(-1)??spots[active],dest)
      if(before<1.92)break
      const alternative=route(spots[i],dest,obstacles(i))
      if(distance(alternative.at(-1)??spots[i],dest)<before){active=i;path=alternative}
    }
    mode='walk'
    say(label(kinds[active])+' в пути · '+(names[id-1]??'Камин'))
  }
  function next(){
    elapsed=0
    const n=round++%6
    if(n===0||n===4){
      active=turn++%actors.length
      mode='walk'
      const p=spots[active]
      path=route(p,{x:p.x>0?-1.98:1.98,z:p.z>1.85?.18:2.87},obstacles(active))
      say(label(kinds[active])+' исследует комнату')
    }else if(n===1)play()
    else if(n===3 && actors.length>1)meet()
    else visit(ids[visitCount++%ids.length])
  }
  function destTooFar(id:number,p:Spot){return (id===1||id===6)&&distance(p,targets.get(id)!)>=1.92}
  function update(t:number,angle:number,hit:number,joy:number){
    const dt=Math.min(.09,t-previous)
    previous=t
    if(held && previous>0)return
    elapsed+=dt
    if(mode==='idle'&&awake&&elapsed>1.45)next()
    if(mode==='walk'&&!path.length){
      if(meeting){
        mode='greet';elapsed=0
        say(label(kinds[active])+' и '+partnerName(kinds[partner])+' приветствуют друг друга')
      }else if(target>=0){
        mode='visit';elapsed=0
        const far=destTooFar(target,spots[active])
        say(label(kinds[active])+(far?' смотрит издалека · '+names[target-1]:' '+verbs[target]))
      }else pause()
    }
    const duration=mode==='ball'?6.4:mode==='greet'?2.4:3.8
    if(mode!=='walk'&&mode!=='idle'&&elapsed>=duration)pause()
    const u=clamp(elapsed/duration)
    const cycle=elapsed/1.6
    const visiting=mode==='visit'
    const dest=targets.get(target)
    room.interact(visiting?target:-1,u)
    room.toy.visible=mode==='ball'
    if(mode==='ball'){
      const ends=[active,partner].map((id,j)=>{
        const p=spots[id],other=spots[j?active:partner]
        const yaw=active===partner?0:face(p,other)
        return {x:p.x+Math.sin(yaw)*.5,z:p.z+Math.cos(yaw)*.5}
      })
      const ball=pass(ends[0],ends[1],cycle)
      room.toy.position.set(ball.x,ball.y,ball.z)
      room.toy.rotation.z=t*4
    }
    actors.forEach((pet,i)=>{
      const p=spots[i],body=bodies[i],kind=kinds[i]
      const moving=active===i&&mode==='walk'&&path.length>0
      const playing=(mode==='ball'||mode==='greet')&&(active===i||partner===i)
      const at=visiting&&active===i&&dest
      let yaw=-p.x*.12+angle*.65,lift=0,paw=0,look=0
      let sleep=!awake&&!(i===hit&&joy)
      if(moving){
        const goal=path[0],d=distance(p,goal),step=Math.min(d,dt*(kind==='rabbit'?2.3:1.62))
        yaw=face(p,goal)
        p.x+=(goal.x-p.x)*step/(d||1);p.z+=(goal.z-p.z)*step/(d||1)
        if(d<=step+.001)path.shift()
        body.step+=step*6
      }else if(playing){
        const other=spots[i===active?partner:active]
        yaw=active===partner?0:face(p,other)
        if(Math.abs(yaw)>1.38)yaw=Math.sign(yaw)*1.38
        if(mode==='ball'){
          const f=cycle%1
          look=-.86*Math.sin(f*Math.PI)
          const receiver=active===partner||i===(Math.floor(cycle)%2?active:partner)
          paw=Math.max(0,1-(receiver?1-f:f)*4)
          lift=.17*paw
        }else{
          paw=Math.abs(Math.sin(u*4*Math.PI))
          lift=paw*.13
        }
      }else if(at){
        const close=distance(p,at)
        yaw=face(p,at)
        look=wall(target)?-.94:.21
        const reach=clamp(Math.min(u,1-u)*5)
        if((target===1||target===6)&&close<1.92){
          const h=target===1?1.052:.465
          lift=reach*h+.36*Math.sin(reach*Math.PI)
          yaw=0;sleep=reach===1&&!(i===hit&&joy)
          pet.root.position.x=p.x+(at.x-p.x)*reach
          pet.root.position.z=p.z+(at.z+.18-p.z)*reach
        }else{
          paw=Math.abs(Math.sin(4*Math.PI*u))
          if(kind==='owl'&&wall(target))lift=reach*1.52
        }
      }
      if(!(at&&(target===1||target===6)&&distance(p,at)<1.92)){
        pet.root.position.x=p.x;pet.root.position.z=p.z
      }
      const diff=yaw-body.yaw
      body.yaw+=Math.atan2(Math.sin(diff),Math.cos(diff))*Math.min(1,dt*7)
      body.speed+=((moving?1:0)-body.speed)*Math.min(1,dt*10)
      const stride=Math.abs(Math.sin(body.step))
      lift+=body.speed*(kind==='owl'?.55+stride*.12:kind==='rabbit'?.31*stride:kind==='penguin'?.02:.078*stride)
      pet.root.position.y=.104+lift
      pads[i].position.x=pet.root.position.x;pads[i].position.z=pet.root.position.z
      pet.pose(t+i,body.yaw,Math.cos(t+i)*.26,look,i===hit?joy:0,sleep,1,body.step,body.speed,paw)
    })
  }
  return {update,play,meet,visit,hold(value:boolean){held=value}}
}
