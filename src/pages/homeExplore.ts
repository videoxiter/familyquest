import type {Point3} from '../lib/homeWorld'
import {locationOf,originals,type Layouts} from '../lib/homeLayout'
import {chooseTrip,pastime,routes,type Stop} from '../lib/exploreLayout'
import {upstairs} from '../lib/homeWorld'

export const approach='Идёт на разведку'
export function reachable(layouts:Layouts,room:number,items:number[]){
  const cells=layouts[room]?.cells??[]
  return routes(cells.map(v=>v%20>=13&&!items.includes(originals[v%20-13])?0:v),room===5)
}
export function excursion(zone:number,map:ReturnType<typeof routes>,leader:number,friend:number|undefined,turn:number,pair:boolean){
  const stops=chooseTrip(map,turn,pair&&friend!==undefined)
  if(!stops.length)return
  const y=upstairs(zone)?5:0
  const members=stops.map((stop:Stop,index)=>{
    const points=stop.path.map((i):Point3=>{
      const {x,z}=locationOf(zone,i)
      return [x,y,z]
    })
    const gate:Point3=zone===5?[1,0,10]:[points[0][0],y,1.98]
    return {i:index?friend!:leader,stop,points:[gate,...points]}
  })
  const title=members.length===1?pastime[stops[0].kind]:turn%2?'Прыжки вдвоём':'Игра в мяч'
  return {zone,members,title,time:0,stage:'approach' as 'approach'|'enter'|'play'|'leave',cursor:0}
}
export type Trip=NonNullable<ReturnType<typeof excursion>>
