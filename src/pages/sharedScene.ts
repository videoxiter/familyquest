import {builds,commands,line,type HouseEvent,type Point} from '../lib/homeClock'
import {activitySpot,cues} from '../lib/land'
import {activities,itinerary,rooms,spot} from '../lib/homeWorld'
import {gatherings} from '../lib/homeLife'
import {pairedSpot} from './homeTogether'
import {excursion,reachable} from './homeExplore'
import type {Layouts} from '../lib/homeLayout'

export function eventTitle(e:HouseEvent){
  if(e.plan?.nature)return (e.plan.nature==='park'?'Участок':rooms[e.place])+' · '+cues[e.plan.nature]
  const project=e.plan?.workshop?.working
  if(project!=null)return rooms[e.place]+' · '+builds[project].name
  const title=e.kind==='meet'?gatherings[e.action][1]:e.kind==='walk'?'Исследование':e.kind==='pair'?'Прогулка друзей':
    commands[e.action]||activities[e.place]
  return rooms[e.place]+' · '+title
}

// Абсолютное время задаёт и маршрут, и момент взаимодействия. Частота кадров на них не влияет.
export function sharedScene(events:HouseEvent[],count:number,layouts:Layouts,owned:number[]){
  const [e,prev]=events
  const project=e.plan?.workshop?.working
  const cue=e.plan?.nature
  const build=project==null||cue?undefined:builds[project]
  const plan=e.plan?.zones.length===count?e.plan:undefined
  const lead=e.actor%count,other=plan?.other??(lead+1)%count
  const tour=e.kind==='walk'||e.kind==='pair'?
    excursion(e.place,reachable(layouts,e.place,owned),lead,count>1?other:undefined,Math.floor(e.at/60000),e.kind==='pair'):undefined
  const group=e.kind==='meet'&&(count>1||e.action===5)?
    (e.action===5?Array.from({length:count},(_,i)=>i):[lead,other]):[]
  const tracks=Array.from({length:count},(_,i)=>{
    const zone=plan?.zones[i]??(e.kind==='call'&&lead!==i?e.origin:e.place)
    const action=(e.kind==='call'&&i===lead||e.kind==='all')&&commands[e.action]||activities[zone]
    const from=plan?.origins[i]??(prev?.kind==='call'&&prev.actor%count!==i?prev.origin:e.origin)
    const steps=itinerary(from,zone,i,action)
    const seat=group.indexOf(i)
    const index=tour?.members.findIndex(m=>m.i===i)??-1
    const member=tour?.members[index]
    const start=spot(from,i)
    const end=spot(zone,i)
    let at:Point=end
    if(member){
      at=zone===5?[1,0,9.86-index*1.78]:[end[0],end[1],1.98]
    }else if(group.length===2&&zone===e.place){
      at=pairedSpot(zone,Math.max(0,seat))
      if(seat<0){
        const side=Array.from({length:count},(_,n)=>n).filter(n=>!group.includes(n)).indexOf(i)
        at=pairedSpot(zone,side);at[0]+=side?1.86:-1.86
      }
    }else at=spot(zone,i,action)
    if(build){
      // Башня закрывает центр кадра. У неё работаем с боков, начиная с внутренней стороны сада.
      const dx=project===3?[-1.27,1.27,-2.62,-3.96][i]:(i-(count-1)/2)*1.31
      at=[build.x+dx,0,7.99-Math.abs(dx)*.11]
    }
    if(cue)at=activitySpot(cue,i,count,e.plan?.site??0)
    steps[steps.length-1]=at
    const ingress=line([start,...steps],14)
    const inward=member&&line([at,...member.points],index===0&&tour?.members.length===1?11:6)
    const outward=member&&line([...member.points].reverse().concat([at]),tour?.members.length===1?11:6)
    const restore=line([at,end],6)
    return (age:number)=>{
      let motion=ingress(age-i*.25)
      const visiting=!!member&&age>=15&&age<46
      if(inward&&outward&&visiting){
        if(age<33)motion=inward(age-15-index*6)
        else motion=outward(age-33-(tour!.members.length-1-index)*6)
      }
      if(age>=46)motion=restore(age-46)
      const label=age>=46?activities[zone]:seat>=0&&age>=15?gatherings[e.action][1]:
        member&&age>=27&&age<33?tour!.title:member?'Исследует':action
      const task=age>=15&&age<46?build:undefined
      const nature=age>=15&&age<46?cue:undefined
      return {...motion,zone,action:nature?cues[nature]:task?.job??label,visiting,task,nature}
    }
  })
  return (age:number)=>{
    const trip=tour&&age>=15&&age<46?{...tour,stage:age<27?'enter' as const:age<33?'play' as const:'leave' as const,time:age-27}:undefined
    const meeting=group.length&&age>=15&&age<46?{members:group,kind:e.action,started:true,time:(age-15)%7.5,manual:false}:undefined
    return {frames:tracks.map(track=>track(age)),trip,meeting,title:trip?.stage==='play'?rooms[e.place]+' · '+trip.title:eventTitle(e)}
  }
}
