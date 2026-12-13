import { nature,type Game,type Signals,type Mood } from '../lib/petFeelings'
import type { dreams } from './roomDreams'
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

export function roomLife(room:Room,actors:Pet[],pads:Mesh[],kinds:Species[],winter:boolean,birthday:boolean,night:boolean,say:(s:string)=>void,fx:ReturnType<typeof dreams>,signals:Signals,evening:boolean){
  const blocks:Block[]=[{x:0,z:-2.36,radius:2}]
  if(winter)blocks.push({x:3.33,z:-1.55,radius:2.28})
  if(birthday)blocks.push({x:0,z:2.86,radius:1.04})
  const targets=new Map<number,Spot>([[0,{x:0,z:-1.94}]])
  for(const [id,g] of room.furniture){
    targets.set(id,g.position)
    if(!wall(id))blocks.push(circle(g.position,id===1?1.49:id===6?1.11:.99))
  }
  const spots:Spot[]=[]
  const obstacles=(i:number)=>blocks.concat(spots.flatMap((p,j)=>j===i?[]:[
    circle(p,Math.min(i===0||j===0?1.57:1.36,spots[i]?distance(spots[i],p)-.001:Infinity))
  ]))
  // Space beds independently of the last game, including when a pair just hugged.
  const beds:Spot[]=[]
  const row=[[0],[-1,1],[0,-1.92,1.92],[-.83,-2.7,1.02,2.87]][actors.length-1]
  row.forEach(x=>beds.push(freeSpot({x,z:2.88},blocks.concat(beds.map(p=>circle(p,1.78))))))
  const bodies=actors.map((pet,i)=>{
    const p=freeSpot(pet.root.position,obstacles(i))
    spots.push(p)
    return {yaw:-p.x*.15,step:0,speed:0}
  })
  const ids=[...targets.keys()]
  let active=0,partner=0,round=0,turn=0,visitCount=0,elapsed=0,previous=0
  let mode:'idle'|'walk'|'visit'|'ball'|'greet'='idle'
  let target=-1,path:Spot[]=[],awake=!night
  let action:Game|null=null, photographed=false, carried=-1, sleeping=night
  let bubbleTime=0,rest=night?1:0,rounds=0
  let follower:Spot[]=[],reroute=0
  function feel(i:number,m:Mood,text:string){
    signals.mood(i,m);fx.think(i,text);bubbleTime=3.3
  }
  function stroke(i:number){
    if(held)return
    feel(i,'joy',kinds[i]==='cat'?'Мур-р-р!':'Ещё за ушком!')
  }
  let held=false,meeting=false
  const pause=()=>{mode='idle';path=[];elapsed=0;target=-1;meeting=false;awake=!night;action=null;photographed=false;follower=[];reroute=0;carried=-1;sleeping=night
    kinds.forEach((_,i)=>signals.mood(i,night?'sleep':'curious'))
  }
  function play(){
    if(held)return
    pause();awake=true;sleeping=false;mode='ball'
    active=turn++%actors.length
    partner=(active+1)%actors.length
    signals.mood(partner,'play');feel(active,'play',active===partner?'Лови!':'Лови мячик!')
    say(actors.length===1?'Искра подбрасывает мячик':label(kinds[active])+' и '+partnerName(kinds[partner])+' играют в мяч')
  }
  function meet(){
    if(held||actors.length<2)return
    pause();awake=true;sleeping=false;meeting=true
    active=turn++%actors.length
    partner=(active+1)%actors.length
    path=route(spots[active],spots[partner],obstacles(active))
    mode='walk'
    say(label(kinds[active])+' зовёт друга на встречу')
  }
  function visit(id:number){
    if(held)return
    pause();awake=true;sleeping=false;target=id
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
    feel(active,'curious',id===4?'Что почитать?':'Загляну сюда!')
    say(label(kinds[active])+' в пути · '+(names[id-1]??'Камин'))
  }
  function escapePath(i:number){
    const p=spots[i],blocks=obstacles(i)
    let best:Spot[]=[]
    for(const x of [p.x>0?-4.6:4.6,p.x>0?4.6:-4.6]){
      for(const z of [2.91,-.9]){
        const steps=route(p,{x,z},blocks)
        if(distance(p,steps.at(-1)??p)>distance(p,best.at(-1)??p))best=steps
        if(distance(p,best.at(-1)??p)>3)return best
      }
    }
    return best
  }
  function game(g:Game,a=0,b=1){
    if(held||a===b||!actors[a]||(!actors[b]&&g!=='sleep'&&g!=='cheer'))return
    if(g==='dance'&&signals.hearts(a,b)<3||g==='jump'&&signals.hearts(a,b)<6)return
    pause();action=g;awake=true;sleeping=false;active=a;partner=b;mode='greet'
    if(g==='sleep'||g==='cheer'){
      const sleep=g==='sleep'
      partner=active
      kinds.forEach((_,i)=>signals.mood(i,sleep?'sleep':'cheer'))
      feel(a,sleep?'sleep':'cheer',sleep?'Спокойной ночи':'Ура! Получилось!')
      say(sleep?'Пижамы, кроватки и тихий свет':'Семья справилась с делом! Празднуем вместе!')
      return
    }
    const lines={hug:'Обнимемся!',race:'Догоняй!',hide:'Я прячусь!',dance:'Танцуем!',jump:'Прыжок вместе!'}
    signals.mood(b,g==='hug'?'love':'play')
    feel(a,g==='hug'?'love':'play',lines[g])
    say(label(kinds[a])+' и '+partnerName(kinds[b])+' · '+lines[g])
    if(g==='race'||g==='hide'){
      path=escapePath(a)
      if(distance(spots[a],path.at(-1)??spots[a])<1.6){
        const alt=escapePath(b)
        if(distance(spots[b],alt.at(-1)??spots[b])>1.6){
          active=b;partner=a;path=alt;feel(active,'play',lines[g])
        }
      }
    }else if(g==='hug'){
      path=route(spots[a],spots[b],obstacles(a))
      mode='walk';meeting=true
    }
  }
  function carry(i:number,p:Spot,seat:number,drop:boolean){
    if(held)return
    if(carried!==i){
      pause();sleeping=false;awake=true;active=i;carried=i
      feel(i,'wonder','Ой, лечу!')
    }
    spots[i]=freeSpot(p,obstacles(i))
    if(drop){
      carried=-1
      if((seat===1||seat===6)&&targets.has(seat)){
        target=seat;mode='walk';path=route(spots[i],targets.get(seat)!,obstacles(i))
      }else{
        say(label(kinds[i])+' на новом месте')
        feel(i,'joy','Мне тут нравится!')
      }
      elapsed=0
    }
  }
  function next(){
    elapsed=0
    if(evening&&round===0){round++;game('sleep');return}
    const n=round++%8
    if(n===0||n===4){
      active=turn++%actors.length
      mode='walk'
      const p=spots[active]
      path=route(p,{x:p.x>0?-1.98:1.98,z:p.z>1.85?.18:2.87},obstacles(active))
      feel(active,'curious',nature[kinds[active]][1])
      say(label(kinds[active])+' исследует комнату')
    }else if(n===1)play()
    else if(n===3 && actors.length>1)meet()
    else if(n===6||n===7){
      const a=rounds++%actors.length,b=(a+1)%actors.length
      const favoriteGame=nature[kinds[a]][3]
      if(favoriteGame==='book'&&targets.has(4))visit(4)
      else if(favoriteGame==='ball'||a===b||favoriteGame==='book')play()
      else game(favoriteGame,a,b)
    }
    else visit(ids[visitCount++%ids.length])
  }
  function destTooFar(id:number,p:Spot){return (id===1||id===6)&&distance(p,targets.get(id)!)>=1.92}
  function update(t:number,angle:number,hit:number,joy:number){
    const dt=Math.min(.09,t-previous)
    previous=t
    if(held && previous>0)return
    if(bubbleTime>0&&(bubbleTime-=dt)<=0)fx.remove()
    elapsed+=dt
    if(carried>=0)elapsed=0
    if(action==='sleep'&&elapsed>1.3)sleeping=true
    rest=clamp(rest+(sleeping?dt:-dt)*1.25)
    room.bedtime(rest)
    if(mode==='idle'&&awake&&elapsed>1.45)next()
    if(mode==='walk'&&!path.length){
      if(meeting){
        mode='greet';elapsed=0
        const close=distance(spots[active],spots[partner])<2.1
        if(action==='hug'&&!close)action=null
        feel(active,'love',action?'Обнимаю ♥':'Дай лапу!')
        signals.mood(partner,'love')
        say(label(kinds[active])+' и '+partnerName(kinds[partner])+(action?' обнимаются и отдыхают':' приветствуют друг друга'))
      }else if(target>=0){
        mode='visit';elapsed=0
        const far=destTooFar(target,spots[active])
        say(label(kinds[active])+(far?' смотрит издалека · '+names[target-1]:' '+verbs[target]))
      }else pause()
    }
    const duration=action==='sleep'?8:action==='race'||action==='hide'?6:action?4.6:mode==='ball'?6.4:mode==='greet'?2.4:3.8
    if(mode!=='walk'&&mode!=='idle'&&elapsed>=duration){
      pause()
      say(night?'Питомцы спят. Начни игру, чтобы разбудить их.':'Питомцы выбирают новое занятие.')
    }
    const u=clamp(elapsed/duration)
    const cycle=elapsed/1.6
    const chasing=action==='race'||action==='hide'
    if(chasing){
      if(action==='hide'&&u>.32)path=[]
      if(action==='race'&&!path.length&&u<.82&&elapsed>=reroute){
        reroute=elapsed+.42
        path=escapePath(active)
      }
      if((action==='race'||u>.52)&&Math.floor(elapsed*4)!==Math.floor((elapsed-dt)*4)){
        follower=route(spots[partner],spots[active],obstacles(partner))
      }
      if(action==='hide'&&u>=.69&&u-dt/duration<.69)feel(active,'wonder','Ку-ку!')
    }
    if(!photographed&&u>(action==='hide'?.53:.36)&&(mode==='ball'||mode==='greet')&&action!=='sleep'){
      photographed=true
      const title=action==='cheer'?'Семейная победа':action==='hug'?'Объятия':action==='race'?'Догонялки':action==='hide'?'Прятки':action==='dance'?'Танец друзей':action==='jump'?'Двойной прыжок':mode==='ball'?'Игра в мяч':'Дай лапу'
      signals.moment({title,key:action??mode,pair:active!==partner?[active,partner]:undefined})
    }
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
      const steps=i===partner&&chasing?follower:path
      const moving=((active===i&&(mode==='walk'||chasing))||(chasing&&partner===i))&&steps.length>0
      const playing=(mode==='ball'||mode==='greet')&&(active===i||partner===i)
      const at=visiting&&active===i&&dest
      let yaw=-p.x*.12+angle*.65,lift=0,paw=0,look=0
      let sleep=sleeping&&!(i===hit&&joy)
      if(moving){
        const goal=steps[0],d=distance(p,goal),step=Math.min(d,dt*nature[kind][2]*(chasing?1.95:1))
        yaw=face(p,goal)
        const other=spots[i===active?partner:active]
        const crowded=chasing&&distance(p,other)<1.43&&distance(goal,other)<distance(p,other)
        if(crowded)steps.length=0
        else {
          p.x+=(goal.x-p.x)*step/(d||1);p.z+=(goal.z-p.z)*step/(d||1)
          if(d<=step+.001)steps.shift()
          body.step+=step*6
        }
      }else if(action==='cheer'){
        paw=.8+.42*Math.sin(t*16);lift=.46*Math.abs(Math.sin(t*5+i))
      }else if(action==='sleep'||sleeping){
        yaw=0
      }else if(playing){
        const other=spots[i===active?partner:active]
        yaw=active===partner?0:face(p,other)
        if(Math.abs(yaw)>1.38)yaw=Math.sign(yaw)*1.38
        if(action==='hug'){
          paw=1.28;look=.2;sleep=u>.56
        }else if(action==='dance'||action==='jump'){
          yaw=(i===partner?-1:1)*u*4*Math.PI
          paw=1;lift=(action==='jump'?.95:.24)*Math.abs(Math.sin(4*Math.PI*u))
        }else if(mode==='ball'){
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
      if(rest>0){
        pet.root.position.x+=(beds[i].x-pet.root.position.x)*rest
        pet.root.position.z+=(beds[i].z-pet.root.position.z)*rest
      }
      if(action==='hug'&&mode==='greet'&&playing){
        const other=spots[i===active?partner:active]
        const f=clamp(Math.min(u,1-u)*5)*.16
        pet.root.position.x+=(other.x-p.x)*f
        pet.root.position.z+=(other.z-p.z)*f
      }
      if(action==='hide'&&active===i&&u>.23&&u<.69){
        const duck=Math.sin(Math.PI*(u-.23)/.46)
        look=.85*duck
      }
      if(carried===i){lift=.92;paw=1}
      const diff=yaw-body.yaw
      body.yaw+=Math.atan2(Math.sin(diff),Math.cos(diff))*Math.min(1,dt*7)
      body.speed+=((moving?1:0)-body.speed)*Math.min(1,dt*10)
      const stride=Math.abs(Math.sin(body.step))
      lift+=body.speed*(kind==='owl'?.55+stride*.12:kind==='rabbit'?.31*stride:kind==='penguin'?.02:.078*stride)
      pet.root.position.y=.104+lift+.34*rest
      pads[i].position.x=pet.root.position.x;pads[i].position.z=pet.root.position.z
      pet.pose(t+i,body.yaw,Math.cos(t+i)*.26,look,i===hit?joy:action==='cheer'?.85:0,sleep,1,body.step,body.speed,paw)
      if(action==='cheer')pet.clap(t)
      if(action==='hug'&&playing)pet.embrace()
    })
    fx.hide(active,action==='hide'?(u-.29)/.53:0)
    fx.frame(t,rest,action==='cheer')
  }
  return {update,play,meet,visit,game,carry,stroke,hold(value:boolean){held=value;if(value)carried=-1}}
}
