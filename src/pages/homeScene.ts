import {seconds,type Broadcast} from '../lib/homeClock'
import {sharedScene} from './sharedScene'
import {workshopArt} from './workshopArt'
import {landArt} from './landArt'
import type {Land} from '../lib/land'
import {approach,excursion,reachable,type Trip} from './homeExplore'
import {centers,columns} from '../lib/homeLayout'
import {activities,outdoors,wingCenters} from '../lib/homeWorld'
import {advance,addHearts,choosePartner,familyClock,gatherings,initialNeeds,nightHour,plan,readyToParty,type Entry,type Needs} from '../lib/homeLife'
import {pairedSpot,togetherArt} from './homeTogether'
import {journal} from './lifeJournal'
import {houseSound} from './homeSound'
export type LifeInfo={bondNotice:string;hour:number;speech:string;friends:(Needs&{habit:string;partner?:number;hearts:number})[];entries:Entry[];away:Entry[];saved:boolean}
import * as T from 'three'
import { createPet } from '../components/petModel'
import { nature } from '../lib/petFeelings'
import {workScene} from './homeWorkScene'
import {completed,newScenes,changes,workNames,type Effect,type ProgressSnapshot} from '../lib/homeWorld'
import { itinerary,rooms,spot,type Call,type Point3 } from '../lib/homeWorld'
import type { RoomState } from './LivingRoom'
import { buildHouse } from './homeArt'
import type { Decor } from './BigHome'

const views=[
  [0,5.29,2.4,25,20],[-6.45,2.1,0,9.8,6.6],[6.45,2.1,0,9.8,6.6],
  [-6.45,7.19,0,9.8,6.6],[6.45,7.19,0,9.8,6.6],
  [-4.85,1.08,6.86,14.4,8],[6.53,1.13,6.9,10.96,8],[8.35,1.75,4.52,6.1,5.32]
]
for(const [i,x] of wingCenters.entries())views.push(i>=5?[x,2.13,6.52,9.3,7.2]:[x,i===2||i===3?7.2:2.1,0,9.15,6.6])
const labels=activities
export function mountHome(canvas:HTMLCanvasElement,state:RoomState,initial:Decor,report:(s:string[])=>void,select:(zone:number)=>void,caption:(text:string)=>void,id:string,publish:(v:LifeInfo)=>void,initialBonds:Record<string,number>,earn:(a:string,b:string)=>Promise<Record<string,number>>){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'low-power'})
  renderer.setPixelRatio(Math.min(1.7,devicePixelRatio))
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-12,12,9,-9,.1,110)
  const workshop=workshopArt(scene)
  const estate=landArt(scene)
  const parkView=[-27.1,1.3,6.6,17.1,11.3]
  let landData:Land|undefined,calendar=true
  const night=state.house.phase==='night',evening=state.house.phase==='evening'
  const sun=new T.DirectionalLight(evening?0xffbe83:0xfff0d7,night?1:1.75)
  sun.position.set(-5,12,8)
  scene.add(sun,new T.HemisphereLight(night?0xc0cbff:0xfffaff,0xffd0da,night?1.49:1.81))
  const hearth=new T.PointLight(0xff933f,12,6)
  hearth.position.set(-6.07,1.47,-.02);scene.add(hearth)
  const floor=new T.CircleGeometry(.65,22)
  const shade=new T.MeshBasicMaterial({transparent:true,opacity:.22,color:0x372949,depthWrite:false})
  const cast=[{kind:'fox' as const,name:'Искра',look:{}},...state.guests]
  const actors=cast.map(({kind},i)=>{
    const pet=createPet(kind,i?0:state.house.fed,!i&&!!state.toys,cast[i].look)
    pet.dress(nature[kind][4])
    pet.root.scale.setScalar(i?.645:.705)
    const shadow=new T.Mesh(floor,shade);shadow.rotation.x=-Math.PI/2
    const zone=night?3:[1,2,4,3][i]
    const p=new T.Vector3(...spot(zone,i))
    scene.add(pet.root,shadow)
    return {pet,p,kind,zone,shadow,returning:false,steps:[] as Point3[],action:labels[zone],
      needs:initialNeeds(i),visits:rooms.map(()=>0),wait:2.4+i*1.41,turn:1,yaw:0,stride:0,planned:null as Call|null}
  })
  let info=initial,art=decorate(initial)
  function decorate(next:Decor){
    scene.background=new T.Color(night?0x152340:evening?0xaa7190:next.weather&&next.season!==3?0x7ca3c1:0x84cdec)
    return buildHouse(scene,next.home,next.season,next.beds,night,Object.keys(state.house.items).map(Number),next.layouts,next.editing)
  }
  let frame=0,visible=false,stop=false,last=0,t=0,angle=-.085,zone=0,zoom=1
  let tilt=20
  let cameraView=views[0].slice(),message=''
  const media=matchMedia('(prefers-reduced-motion: reduce)')
  const quiet=()=>media.matches||document.documentElement.dataset.motion==='off'
  let film:ReturnType<typeof workScene>|undefined,elapsed=0
  let queue:Effect[]=[]
  const clock=familyClock(state.zone)
  const diary=journal(id,clock),social=togetherArt(scene),sound=houseSound()
  const tokens=['fox',...state.guests.map(g=>g.token)]
  actors[0].visits=diary.habits('fox')
  let bonds=addHearts({},initialBonds,tokens),bondNotice=''
  async function befriend(i:number,j:number){
    const a=tokens[i],b=tokens[j],key=[a,b].sort().join('|')
    if(!a||!b||a===b||(bonds[key]??0)>=6)return
    const before=bonds[key]??0
    try{
      bonds=addHearts(bonds,await earn(a,b),tokens)
      bondNotice=bonds[key]>before?'♥ Дружба выросла · '+cast[i].name+' и '+cast[j].name:''
    }catch{bondNotice='Дружбу не удалось сохранить. Проверь связь и видимость питомцев.'}
  }
  let viewMode=-1,clockMode=-1,fastStart=0,lastInfo=-1,round=0,meetAt=12
  let gathering:{kind:number;members:number[];time:number;started:boolean;manual:boolean}|undefined
  let speech='',lastFrame=0
  let hour=clock(Date.now())
  function updateTime(){
    hour=clockMode===-2?(6+(t-fastStart)/75)%24:clockMode>=0?clockMode:clock(Date.now())
  }
  const owned=Object.keys(state.house.items).map(Number)
  let trip:Trip|undefined,exploreAt=4,tripCount=0,placeIndex=-1
  const turns=new Map<number,number>()
  function visitor(i:number){return trip?.members.find(m=>m.i===i)}
  function endTrip(reset=false){
    if(!trip)return
    for(const [index,{i,points}] of trip.members.entries()){
      const a=actors[i]
      if(a.planned?.activity===approach)a.planned=null
      if(a.action!==approach)continue
      if(trip.stage!=='approach'){
        if(reset){
          a.p.set(...spot(trip.zone,i));a.steps=[];a.returning=false
        }else if(trip.stage==='play'||index<trip.cursor){
          const visited=points.slice(0,points.length-a.steps.length)
          a.steps=visited.reverse()
          a.returning=a.steps.length>0
        }
      }
      a.action=activities[a.zone];a.wait=2
    }
    trip=undefined;speech='';exploreAt=t+16;meetAt=t+4
  }
  function beginTrip(place:number,i:number,pair:boolean){
    if(stop||quiet()||info.editing||!actors[i])return false
    const map=reachable(info.layouts,place,owned)
    const key=pair&&map.pairs.length?place+20:place
    const turn=turns.get(key)??0
    const candidate=excursion(place,map,i,buddy(i),turn,pair)
    if(!candidate)return false
    resetGroup();trip=candidate
    turns.set(key,turn+1)
    speech=rooms[place]+' · '+(trip.members.length===2?'Поиграем вместе?':'Что здесь нового?')
    for(const m of trip.members)go(m.i,{zone:place,activity:approach})
    return true
  }
  function exploreFrame(dt:number){
    if(!dt||stop||quiet()||film||info.editing||gathering)return
    if(!trip){
      if(t<exploreAt||nightHour(hour))return
      exploreAt=t+6
      const options=Object.keys(info.layouts).map(Number).filter(n=>info.layouts[n].cells.length)
      if(!options.length)return
      const i=tripCount%actors.length
      if(actors[i].needs.energy<18)return
      const start=placeIndex<0?Math.max(0,options.indexOf(zone)):(placeIndex+1)%options.length
      for(let k=0;k<options.length;k++){
        const place=options[(start+k)%options.length]
        const pair=actors.length>1&&((turns.get(place)??0)>(turns.get(place+20)??0))
        if(beginTrip(place,i,pair)){placeIndex=options.indexOf(place);tripCount++;break}
      }
      return
    }
    const g=trip
    if(g.members.some(({i})=>actors[i].steps.length||actors[i].planned))return
    if(g.stage==='approach'){g.stage='enter';g.cursor=0}
    if(g.stage==='enter'){
      if(g.cursor<g.members.length){
        const m=g.members[g.cursor++]
        actors[m.i].steps=m.points.slice()
        return
      }
      g.stage='play';speech=rooms[g.zone]+' · '+g.title
      for(const {i} of g.members)actors[i].visits[g.zone]++
    }
    if(g.stage==='play'){
      g.time+=dt
      if(g.time<6)return
      diary.record(rooms[g.zone]+' · '+g.title)
      speech='';g.stage='leave'
    }
    if(g.cursor){
      const m=g.members[--g.cursor]
      actors[m.i].steps=m.points.slice(0,-1).reverse()
      if(g.cursor)actors[m.i].steps.push(g.zone===5?[1,0,8.08]:[spot(g.zone,m.i)[0],m.points[0][1],1.68])
    }else{
      for(const {i} of g.members){
        const a=actors[i]
        a.steps=[spot(g.zone,i)]
        a.returning=true
        a.action=activities[g.zone];a.wait=2
      }
      endTrip()
    }
  }
  function buddy(i:number){return choosePartner(tokens,bonds,i,round)}
  function resetGroup(){
    if(!gathering)return
    for(const i of gathering.members){
      const a=actors[i]
      if(a.planned?.activity===gatherings[gathering.kind][1])a.planned=null
      if(a.action===gatherings[gathering.kind][1])a.action=activities[a.zone]
      a.wait=1.5+i*.48
    }
    gathering=undefined;speech='';meetAt=t+22
  }
  function invite(kind:number,i:number,manual=false){
    if(!gatherings[kind])return
    const j=buddy(i)
    if(kind!==5&&j===undefined)return
    endTrip();resetGroup()
    bondNotice=''
    const members=kind===5?actors.map((_,n)=>n):[i,j!]
    gathering={kind,members,time:0,started:false,manual}
    const [target,activity,question]=gatherings[kind]
    speech=cast[i].name+' · '+question
    actors.forEach((a,n)=>{
      if(!members.includes(n)&&a.zone===target&&!a.planned)go(n,{zone:target,activity:activities[target]})
    })
    for(const n of members)go(n,{zone:target,activity})
    round++
  }
  function life(dt:number){
    if(!dt||stop||quiet()||film)return
    if(t-lastFrame>=1){lastFrame=t;updateTime()}
    exploreFrame(dt)
    if(trip)return
    if(!gathering&&t>=meetAt){
      meetAt=t+23
      if(hour>=18&&hour<22&&readyToParty(info.home.effects)&&!diary.celebrated(info.home.day)&&clockMode===-1){
        invite(5,0)
      }else if(!nightHour(hour)&&actors.length>1){
        const lead=actors.reduce((a,b)=>a.needs.company<b.needs.company?a:b)
        const i=actors.indexOf(lead),j=buddy(i)!
        const hearts=bonds[[tokens[i],tokens[j]].sort().join('|')]??0
        const options=info.weather&&info.season!==0?[3,2,1,4,0,6,7]:[0,1,2,3,4,6,7,8]
        const kind=actors[j].needs.energy<24?2:options[(round+hearts)%options.length]
        invite(kind,kind===2&&actors[j].needs.energy<24?j:i)
      }
    }
    const g=gathering
    if(!g)return
    if(!g.manual&&g.kind===5&&!readyToParty(info.home.effects)){resetGroup();return}
    const [place,activity,,reply]=gatherings[g.kind]
    if(!g.started&&g.members.every(i=>!actors[i].steps.length&&actors[i].zone===place&&actors[i].action===activity)){
      g.started=true;sound.chime()
      if(g.kind===5&&!g.manual)diary.celebrate(info.home.day)
      speech=g.members.length>1?cast[g.members[1]].name+' · '+reply:'Время танцевать!'
    }
    if(g.started){
      g.time+=dt
      if(g.time>3.6)speech=activity+(g.members.length>1?' · Вместе веселее!':' · Ура!')
      if(g.time>7.5){
        diary.record(activity)
        if(g.manual&&g.kind!==5)void befriend(g.members[0],g.members[1])
        for(const i of g.members){
          const a=actors[i]
          a.visits[place]=(a.visits[place]??0)+1
          a.action=activities[place]
        }
        resetGroup()
      }
    }
  }
  function pulse(){
    if(t>=lastInfo&&t-lastInfo<.8)return
    lastInfo=t
    const friends=actors.map((a,i)=>{
      const partner=buddy(i)
      return {...a.needs,habit:habitOf(a.visits)?rooms[habitOf(a.visits)]:'',partner,
        hearts:partner===undefined?0:bonds[[tokens[i],tokens[partner]].sort().join('|')]??0}
    })
    publish({bondNotice,hour,friends,speech:film?'':speech,...diary.read()})
  }
  function habitOf(visits:number[]){
    const highest=Math.max(...visits)
    return highest>1?visits.indexOf(highest):0
  }
  function finish(){
    film?.dispose();film=undefined;caption('')
    cameraView=views[zone].slice();tilt=zone===0?20:!outdoors(zone)?9:zone>=13?11:zone===7?19:31
  }
  function cancel(){
    queue=[]
    if(film)finish()
  }
  function play(key:Effect,i:number){
    const count=completed(info.home,key)
    if(!count||quiet()||stop||!actors[i])return
    film=workScene(scene,key,i,count,buddy(i));elapsed=0
    sound.chime()
    caption(cast[i].name+' · '+workNames[key]+(film.helper===undefined?'':' · Помогает '+cast[film.helper].name))
  }
  function enqueue(before:ProgressSnapshot){
    if(quiet()||stop)return
    for(const k of newScenes(before,info.home)){
      if((!zone||changes[k][0]===zone)&&!queue.includes(k))queue.push(k)
    }
  }
  function go(i:number,call:Call){
    const a=actors[i]
    if(a.steps.length&&!quiet()&&!stop){
      if(a.zone===call.zone&&a.zone<=4&&!gathering&&call.activity!==approach&&a.p.z<3){a.action=call.activity;a.planned=null;a.wait=call.activity==='Сон'?14:20}
      else a.planned=call
      return
    }
    a.planned=null
    a.returning=false
    a.action=call.activity
    a.steps=itinerary(a.zone,call.zone,i,a.action)
    if(call.activity===approach){
      const slot=trip?.members.findIndex(m=>m.i===i)??0
      if(call.zone===5)a.steps[a.steps.length-1]=[1,0,9.81-slot*1.73]
      else {
        const [x,y]=spot(call.zone,i)
        a.steps[a.steps.length-1]=[x,y,1.98]
      }
    }
    if(gathering&&gathering.kind!==5&&call.zone===gatherings[gathering.kind][0]){
      const slot=gathering.members.indexOf(i)
      if(slot>=0&&call.activity===gatherings[gathering.kind][1])a.steps[a.steps.length-1]=pairedSpot(call.zone,slot)
      else if(slot<0){
        const extras=actors.map((_,j)=>j).filter(j=>!gathering!.members.includes(j))
        const edge=pairedSpot(call.zone,extras.indexOf(i))
        edge[0]+=extras.indexOf(i)?1.93:-1.93
        a.steps[a.steps.length-1]=edge
      }
    }
    a.zone=call.zone
    a.wait=call.activity==='Сон'?14:call.activity==='Сказка'?20:call.activity==='Ужин'?15:7
    if(quiet()||stop){
      a.yaw=0;a.p.set(...a.steps.at(-1)!);a.steps=[]
    }
  }
  function next(i:number){
    const a=actors[i]
    if(a.planned){const call=a.planned;a.planned=null;go(i,call);return}
    if(visitor(i)||gathering?.members.includes(i))return
    if(nightHour(hour)&&a.zone===3&&a.action==='Сон'){a.wait=5;return}
    const n=a.turn++
    const dest=plan(a.kind,a.needs,hour,n,i,info.weather&&info.season!==0,info.season===0,info.home.greenhouse,habitOf(a.visits))
    const games=['Качели','Горка','Батут','Песочница',...(info.season===0?['Санки','Коньки','Снежки']:[])]
    const available=games.filter(v=>!actors.some(o=>o!==a&&o.zone===5&&o.action===v))
    const action=dest===5?available[(i+n)%available.length]??labels[5]:labels[dest]
    go(i,{zone:dest,activity:action})
  }
  let broadcast:Broadcast|undefined
  let timeline:ReturnType<typeof sharedScene>|undefined
  let sharedFrame:ReturnType<ReturnType<typeof sharedScene>>|undefined
  function align(){
    if(!broadcast||info.editing)return
    if(sharedFrame&&(stop||quiet()&&timeline))return
    timeline??=sharedScene(broadcast.events,actors.length,info.layouts,owned)
    const age=seconds(broadcast,performance.now())
    const stamp=broadcast.events[0].at+age*1000
    hour=clock(stamp)
    t=(stamp%86400000)/1000
    sharedFrame=timeline(age)
    trip=sharedFrame.trip;gathering=sharedFrame.meeting
    speech=sharedFrame.title
    sharedFrame.frames.forEach((f,i)=>{
      const a=actors[i]
      a.zone=f.zone;a.p.set(...f.point);a.action=f.action;a.stride=f.stride*6.5
      a.yaw=f.yaw;a.steps=[];a.planned=null;a.returning=false
    })
  }
  function draw(dt=0){
    if(quiet()){
      if(trip&&!broadcast)endTrip(true)
      cancel()
      if(gathering&&!gathering.started&&gathering.members.every(i=>!actors[i].steps.length)){
        gathering.started=true
        gathering.time=2;gathering.manual=false
      }
    }
    if(film&&(elapsed+=dt)>=7){diary.record(workNames[film.key]+(film.helper===undefined?'':' · Вдвоём'));finish()}
    if(!film&&queue.length&&!stop)play(queue.shift()!,0)
    social.clear()
    if(broadcast)align()
    else life(dt)
    pulse()
    const ratio=canvas.clientWidth/Math.max(1,canvas.clientHeight)
    const speed=quiet()?1:1-Math.exp(-dt*6.4)
    const director=viewMode===-2
    const tracked=director?(trip?.members[0].i??gathering?.members[0]??Math.floor(t/10)%actors.length):viewMode
    const subject=actors[tracked]
    const meetZone=gathering?gatherings[gathering.kind][0]:0
    const close=!info.editing&&gathering?.started&&gathering.kind!==5&&(director||(viewMode===-1&&zone===meetZone))
    const target=viewMode===-4?parkView:close?[views[meetZone][0],(meetZone===4||meetZone===11?5:0)+1.4,meetZone===14?7.4:1.55,5.86,4.12]:viewMode===-3?[4,4.36,2,48.6,20]:subject&&!quiet()?(director&&gathering?.started?views[gatherings[gathering.kind][0]]:
      [subject.p.x,subject.p.y+1.29,subject.p.z,7.48,5.25]):views[zone]
    const following=subject&&visitor(tracked)&&trip?.stage!=='approach'
    const cameraZone=viewMode===-4?13:viewMode===-3?0:following?subject.zone:subject&&!quiet()?(subject.p.z>3?5:1):zone
    cameraView=film?.view??cameraView.map((v,i)=>v+(target[i]-v)*(subject?1-Math.exp(-dt*3.1):speed))
    const cinematic=!!film||!!subject||!!close
    const depth=art.extra
    const offset=!cinematic&&cameraZone===0?depth:0
    const yard=(info.layouts[5]?.cells.length??0)/3
    let frameView=cameraView
    let pitchOverride=0
    const outsideCue=!film&&!info.editing&&viewMode===-1&&zone===5&&broadcast?.events[0].place===5&&broadcast.events[0].plan?.nature
    art.gate.visible=!outsideCue
    if(outsideCue){
      frameView=outsideCue==='salute'?[-2.8,3.54,5.1,12.4,8.6]:
        outsideCue==='facade'?[0,5.2,3.2,22,12.4]:
        ['garland','tree','gifts','toast'].includes(outsideCue)?[-2.92,2.38,6.1,9.3,6.4]:
        [outsideCue==='snowman'?-1.7:-1,1.58,6.2,7.44,4.78]
      pitchOverride=outsideCue==='salute'?6:12
    }else if(viewMode===-4)pitchOverride=33
    else if(!cinematic&&cameraZone===0&&(depth||yard)){
      frameView=[cameraView[0],4.6,3+(depth+yard)/2,cameraView[3],21+.61*(depth+yard)]
    }else if(!cinematic&&zone===5&&yard){
      frameView=info.editing?[0,.6,11+yard/2,13.4,yard+2]:[-2,1.1,7+yard/2,20,9+yard]
      pitchOverride=info.editing?54:39
    }else if(!cinematic&&info.layouts[zone]?.cells.length){
      const size=info.layouts[zone].cells.length*2/columns(zone)
      const floor=views[zone][1]-2.1
      frameView=info.editing?[centers[zone],floor+.55,2.94+size/2,9.3,size+1.9]:
        [centers[zone],floor+1.7,size/2+1,10.1,7+size*.35]
      pitchOverride=info.editing?53:18
    }
    if(!film&&trip?.stage==='play'&&(following||viewMode===-1&&zone===trip.zone)){
      const [a,b]=trip.members.map(m=>actors[m.i].p)
      const u=T.MathUtils.smoothstep(Math.min(trip.time,6-trip.time),0,.86)
      const end=trip.members[0].stop
      const targetX=b?(a.x+b.x)/2:a.x+(end.kind?Math.sin(end.turn*Math.PI/2):0)
      const targetZ=b?(a.z+b.z)/2:a.z+(end.kind?Math.cos(end.turn*Math.PI/2):0)
      const detail=[targetX,a.y+1,targetZ,6,4.7]
      frameView=frameView.map((value,i)=>T.MathUtils.lerp(value,detail[i],u))
      pitchOverride=T.MathUtils.lerp(pitchOverride||18,b&&b.x===a.x?40:23,u)
    }
    const [x,y,z,w,h]=frameView,half=Math.max(w/2,h*ratio/2)/(film?1:zoom)
    camera.left=-half;camera.right=half;camera.top=half/ratio;camera.bottom=-half/ratio
    const pitch=cameraZone===0?20:!outdoors(cameraZone)?9:cameraZone>=13?11:cameraZone===7?19:31
    if(film)tilt=10
    else tilt+=((pitchOverride||pitch)-tilt)*(stop?1:speed)
    camera.position.set(x+38*Math.sin(film?0:angle),y+tilt,z+38*Math.cos(film?0:angle))
    camera.lookAt(x,y,z);camera.updateProjectionMatrix()
    sun.intensity=nightHour(hour)?1:hour>=18?1.5:1.75
    const weather=calendar&&landData&&info.weather?landData.sky.weather:0
    if(weather===5||weather===6)sun.intensity*=.66
    hearth.intensity=11+Math.sin(t*5)
    const notes:string[]=[]
    let effect=''
    actors.forEach((a,i)=>{
      const {pet,p,kind,steps}=a
      pet.root.rotation.z=0
      if(film){
        pet.root.visible=film.index===i||film.helper===i;a.shadow.visible=false
        if(pet.root.visible){
          pet.pajamas.visible=false
          if(i===film.helper){notes.push('Помогает · '+cast[film.index].name);return}
          const thanks=film.animate(elapsed,pet,film.helper===undefined?undefined:actors[film.helper].pet)
          if(thanks&&elapsed-dt<=5.01)caption(cast[i].name+' · '+thanks)
          notes.push(thanks??workNames[film.key])
        }else notes.push(a.action)
        return
      }
      const sync=sharedFrame?.frames[i]
      if(!sync&&!steps.length&&dt>0&&(a.planned||(a.wait-=dt)<=0))next(i)
      const moving=sync?.moving??(steps.length>0)
      const visit=visitor(i)
      if(!sync)advance(a.needs,a.zone,moving,!!visit&&trip?.stage==='play'&&trip.members.length===2||!!gathering?.started&&gathering.members.includes(i),dt)
      let yaw=0,jump=0,paw=0,joy=0
      if(moving&&sync){
        yaw=sync.yaw
        jump=Math.abs(Math.sin(a.stride))*(kind==='rabbit'?.24:.08)+(kind==='owl'?.43:0)
      }else if(moving){
        const [tx,ty,tz]=steps[0]
        const d=Math.hypot(tx-p.x,ty-p.y,tz-p.z)
        const onStairs=ty>0&&ty<5
        const occupied=onStairs&&actors.some((other,j)=>j!==i&&other.steps.length&&
          other.p.y>0&&other.p.y<5&&Math.abs(other.p.z-tz)<.5&&
          (other.p.x-p.x)*Math.sign(tx-p.x)>0&&Math.abs(other.p.x-p.x)<.75)
        const step=occupied?0:Math.min(d,dt*nature[kind][2]*2.05)
        if(d>.001)yaw=Math.atan2(tx-p.x,tz-p.z)
        p.x+=(tx-p.x)*step/(d||1);p.y+=(ty-p.y)*step/(d||1);p.z+=(tz-p.z)*step/(d||1)
        if(step>=d-.001){
          steps.shift()
          if(!steps.length&&!visit&&!a.returning){
            a.visits[a.zone]++
            if(a.zone>=8&&!gathering?.members.includes(i))diary.record(activities[a.zone])
          }
          if(!steps.length)a.returning=false
        }
        a.stride+=step*6.5
        jump=Math.abs(Math.sin(a.stride))*(kind==='rabbit'?.24:.08)+(kind==='owl'?.43:0)
      }
      const exploring=visit&&trip?.stage!=='approach'||a.returning
      pet.root.visible=a.shadow.visible=exploring?cameraZone===0||cameraZone===a.zone:cameraZone===0||outdoors(cameraZone)||p.z<3
      pet.root.position.copy(p)
      const asleep=!moving&&a.zone===3&&!visit&&(!sync||a.action==='Сон'||a.action==='Сказка')
      pet.pajamas.visible=asleep
      const action=a.action
      if(!moving){
        if(sync?.nature){
          const cue=sync.nature
          paw=.56+.44*Math.sin(t*4+i);joy=.61
          yaw=.38*Math.sin(t*2+i)
          if(cue==='splash'||cue==='toast'||cue==='butterfly')jump=.64*Math.abs(Math.sin(t*4+i))
          if(cue==='snowman'||cue==='shovel'||cue==='tend')yaw=.6+.25*Math.cos(t*4+i)
          if(cue==='sunbathe'||cue==='shade'||cue==='fire'||cue==='shelter'){
            paw=.08;pet.root.rotation.z=.13*Math.sin(t+i)
          }
          if(cue==='bird'||cue==='squirrel'||cue==='hedgehog')yaw=-1.42+.32*Math.sin(t*3)
        }
        if(sync?.task){
          yaw=Math.atan2(sync.task.x-p.x,9.03-p.z)
          paw=.55+.45*Math.sin(t*5+i*2)
          jump=.12*paw;joy=.65
        }
        if(action==='Наклон')paw=.32
        if(asleep)jump=.84
        if(action==='Танцы'||action==='Победа'||action==='Праздничный ужин'&&gathering?.started){
          yaw=t*3+i;paw=.92;joy=.5;jump=.45*Math.abs(Math.sin(t*4))
        }
        if(action==='Батут')jump=.74+1.6*Math.abs(Math.sin(t*3))
        if(action==='Качели'){pet.root.position.copy(art.swing.position);jump=.085}
        if(action==='Горка'){
          const phase=(t%4)/4
          const u=phase<.68?(phase/.68)**2:(1-phase)/.32
          pet.root.position.z=4.52+u*2.64;jump=2.46-u*2.21
          if(phase>.68){pet.root.position.x-=1.12*Math.sin(Math.PI*u);yaw=Math.PI}
        }
        if(action==='Санки'){effect=action;jump=.45;pet.root.position.z+=.45*Math.sin(t*3)}
        if(action==='Песочница'){jump=.3;paw=Math.abs(Math.sin(t*4))}
        if(action==='Коньки'){
          pet.root.position.x=-1.64+1.53*Math.sin(t+i*1.57)
          pet.root.position.z=4.84+Math.cos(t+i*1.57)
          yaw=Math.cos(t+i*1.57)*1.44
        }
        if(action==='Ужин'||action==='Снежки'||action==='Музыка'||action==='Садовник'||action==='У плиты')paw=.55+.5*Math.sin(t*5+i)
        if(action==='Снежки'||action==='Сказка'||action==='Ужин'||action==='У плиты'||(!effect&&action==='Сон'))effect=action
        if(action==='Ужин'||action==='У плиты'){yaw=i<2?1.1:-1.1;joy=.5+.4*Math.sin(t*4+i)}
        if(action==='Полоса'){
          pet.root.position.x=6.5+3*Math.sin(t*1.47);jump=Math.abs(Math.sin(t*4))*.85
        }
      }
      pet.root.position.y+=jump
      a.shadow.position.copy(p);a.shadow.position.y+=.078;a.shadow.visible=pet.root.visible&&!asleep
      if(offset&&(!exploring||a.zone===5)){
        const dz=offset*THREEClamp((p.z-2.8)/.55,0,1)
        pet.root.position.z+=dz;a.shadow.position.z+=dz
      }
      a.yaw+=Math.atan2(Math.sin(yaw-a.yaw),Math.cos(yaw-a.yaw))*(sync||quiet()?1:Math.min(1,dt*11))
      pet.pose(t+i,a.yaw,.28*Math.cos(t+i),action==='Наклон'?2.35:0,joy,asleep&&action!=='Сказка',1,a.stride,moving?1:0,paw)
      if(!moving&&pet.root.visible&&action===labels[a.zone]&&!gathering?.members.includes(i))social.solo(pet,a.zone,t+i,i)
      if(visit&&trip?.stage==='play'&&pet.root.visible&&trip.members.length===1){
        social.explore(pet,visit.stop,trip.time)
        a.shadow.position.x=pet.root.position.x;a.shadow.position.z=pet.root.position.z
      }
      notes.push(visit&&trip?.stage==='play'?trip.title:moving?(p.y>0&&p.y<5?'На лестнице':'Идёт · '+rooms[a.zone]):action)
    })
    if(!film&&trip?.stage==='play'&&trip.members.length===2){
      const [a,b]=trip.members.map(m=>actors[m.i].pet)
      if(a.root.visible&&b.root.visible)social.playOutside(a,b,trip.time,trip.title==='Прыжки вдвоём')
    }
    if(message!==notes.join('|')){message=notes.join('|');report(notes)}
    if(!film&&gathering?.started&&actors[gathering.members[0]].pet.root.visible){
      social.meeting(gathering.kind,gathering.members.map(i=>actors[i].pet),gathering.time)
      for(const i of gathering.members)actors[i].shadow.position.x=actors[i].pet.root.position.x
    }
    if(dt)sound.frame(t,film?.zone??subject?.zone??zone,!film&&actors.some(a=>a.steps.length),film?.key==='dishes'||film?.key==='garden'||info.weather&&outdoors(cameraZone))
    art.animate(t,landData&&calendar?weather===2:info.weather,effect,film?.zone??cameraZone,film?.key==='laundry'||actors.some(a=>a.zone===9&&!a.steps.length),offset,cinematic&&!following)
    estate.draw(info.editing?undefined:landData,t,offset,cameraZone,sharedFrame?.frames[0]?.nature,
      actors,sharedFrame?.frames.map(f=>f.moving)??[],info.weather,calendar,viewMode===-4,!!film)
    workshop.draw(info.editing?undefined:broadcast?.events[0].plan?.workshop,t,offset,cameraZone,
      !film&&!!sharedFrame?.frames[0]?.task)
    renderer.render(scene,camera)
  }
  function tick(now:number){
    frame=requestAnimationFrame(tick)
    if(now-last<40)return
    const dt=Math.min(.09,(now-last)/1000);last=now;t+=dt;draw(dt)
  }
  function resume(){
    cancelAnimationFrame(frame)
    if(document.hidden){diary.save();return}
    if(!visible)return
    draw()
    if(!stop&&!quiet())frame=requestAnimationFrame(tick)
  }
  const motion=new MutationObserver(resume)
  motion.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']})
  document.addEventListener('visibilitychange',resume);media.addEventListener('change',resume)
  // При быстром возврате к сцене браузер может прислать выход и вход одной пачкой.
  const watch=new IntersectionObserver(entries=>{
    visible=entries.at(-1)?.isIntersecting??false
    resume()
  })
  watch.observe(canvas)
  const resize=new ResizeObserver(()=>{
    if(!canvas.clientWidth||!canvas.clientHeight)return
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);draw()
  })
  resize.observe(canvas)
  return {
    land(data:Land|undefined,byDate:boolean){landData=data;calendar=byDate;draw()},
    broadcast(data:Broadcast){
      if(broadcast?.events[0].at!==data.events[0].at){
        timeline=undefined;lastInfo=-1
        actors.forEach((a,i)=>{
          a.needs=initialNeeds(i)
          a.visits=rooms.map(()=>0)
          for(const e of [...data.events].reverse()){
            const place=e.kind==='call'&&e.actor%actors.length!==i?e.origin:e.place
            a.visits[place]++
            advance(a.needs,place,false,e.kind==='meet'||e.kind==='pair',4)
          }
        })
      }
      broadcast=data
      draw()
    },
    friendship(next:Record<string,number>){bonds=addHearts(bonds,next,tokens)},
    observe(n:number){
      viewMode=n;angle=0;zoom=1
      if(stop||quiet())cameraView=n===-4?parkView:n===-3?[4,4.36,2,48.6,20]:views[zone].slice()
      draw()
    },
    speed(n:number){clockMode=n;fastStart=t;updateTime();lastInfo=-1;meetAt=t+4;draw()},
    sound:sound.enable,
    explore(place:number,i:number,pair:boolean){
      if(trip||stop||quiet())return false
      cancel()
      const started=beginTrip(place,i,pair)
      draw();return started
    },
    gather(kind:number,i:number){cancel();invite(kind,i,true);lastInfo=-1;draw()},
    photo(){
      draw()
      const a=document.createElement('a')
      a.download='FamilyQuest-'+info.home.day+'.png'
      a.href=canvas.toDataURL('image/png');a.click()
      diary.record('Семейное фото');lastInfo=-1;draw()
    },
    replay(k:Effect,i:number){cancel();play(k,i);draw()},
    start(before:ProgressSnapshot){enqueue(before);draw()},
    skip(){cancel();draw()},
    focus(n:number){cancel();viewMode=-1;zone=n;angle=n===0?-.085:0;zoom=1;if(quiet()||stop)cameraView=views[zone].slice();draw()},
    move(r:number,d:number){cancel();angle=THREEClamp(angle+r,-.31,.31);zoom=THREEClamp(zoom+d,.77,1.48);draw()},
    update(next:Decor){
      if(info===next)return
      if(next.season!==0&&info.season===0)actors.forEach((a,i)=>{
        if(['Санки','Коньки','Снежки'].includes(a.action))go(i,{zone:5,activity:'На прогулке'})
      })
      if(broadcast){
        timeline=undefined
        if(next.editing||info.editing){trip=undefined;gathering=undefined;sharedFrame=undefined;speech=''}
      }else if(trip&&(next.editing||next.home.day!==info.home.day||JSON.stringify(info.layouts[trip.zone])!==JSON.stringify(next.layouts[trip.zone])))endTrip(true)
      const before=info.home
      if(before.day!==next.home.day){cancel();resetGroup()}
      if(film&&completed(next.home,film.key)<film.count)finish()
      queue=queue.filter(k=>completed(next.home,k)>=completed(before,k))
      art.dispose();info=next;art=decorate(next)
      if(stop&&viewMode===-1)cameraView=views[zone].slice()
      enqueue(before);draw()
    },
    call(call:Call){
      cancel();endTrip(stop||quiet());resetGroup();meetAt=t+45;exploreAt=t+24
      actors.forEach((a,i)=>{
        if(call.pet===undefined||call.pet===i)go(i,call)
        else if(a.zone===5&&call.zone===5&&a.action===call.activity)go(i,{zone:5,activity:'На прогулке'})
      })
      draw()
    },
    pause(flag:boolean){stop=flag;resume()},
    cell(x:number,y:number){
      const n=info.editing
      if(!n)return -1
      const ray=new T.Raycaster()
      ray.setFromCamera(new T.Vector2(x,y),camera)
      const part=ray.intersectObjects(scene.children,true).find(hit=>hit.object.parent?.userData.zone===n)
      const p=part?.point??ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),views[n][1]>5?-5:0),new T.Vector3())
      if(!p)return -1
      const col=Math.floor((p.x-centers[n]+columns(n))/2)
      const row=Math.floor((p.z-(n===5?11:2.94))/2)
      return col<0||col>=columns(n)?-1:row*columns(n)+col
    },
    tap(x:number,y:number){
      if(film){cancel();draw();return}
      if((zone&&viewMode!==-3)||(viewMode!==-1&&viewMode!==-3)){viewMode=-1;select(0);draw();return}
      const ray=new T.Raycaster()
      ray.setFromCamera(new T.Vector2(x,y),camera)
      const hit=ray.intersectObjects(scene.children,true).find(p=>p.point.z>=-3.2&&p.object instanceof T.InstancedMesh)
      if(!hit)return
      if(hit.object.parent?.userData.zone){select(hit.object.parent.userData.zone);return}
      const p=hit.point.clone()
      if(p.z>3.1)p.z-=art.extra
      if(Math.abs(p.x)>11){select(p.z>3?p.x<0?13:14:p.x>19?12:p.y>4.93?p.x<0?10:11:p.x<0?8:9);return}
      select(p.z>3.1?p.x<2?5:info.home.greenhouse&&p.x>6&&p.z<5.8?7:6:p.y>4.93?p.x<0?3:4:p.x<0?1:2)
    },
    dispose(){
      cancelAnimationFrame(frame);watch.disconnect();resize.disconnect();motion.disconnect()
      document.removeEventListener('visibilitychange',resume);media.removeEventListener('change',resume)
      actors.forEach(a=>a.pet.dispose());floor.dispose();shade.dispose();film?.dispose();art.dispose()
      estate.dispose();workshop.dispose();social.dispose();sound.dispose();diary.save();renderer.dispose()
    }
  }
}
const THREEClamp=T.MathUtils.clamp
