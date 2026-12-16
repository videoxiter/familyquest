export type PetMind={
  needs:number[];visits:number[];reason:string;zone:number;together:number[]
  memories:{at:number;zone:number;scene:number|null;company:boolean}[]
}
export type Workshop={shifts:number;bonus:number;working:number|null;scheduled:boolean}
export const builds=[
  {name:'Цветочная арка',zone:13,x:-16.95,job:'Выращивает цветы'},
  {name:'Ягодная грядка',zone:14,x:13.05,job:'Сажает ягоды'},
  {name:'Праздничные фонарики',zone:13,x:-13.05,job:'Вешает фонарики'},
  {name:'Ветряная мельница',zone:14,x:16.95,job:'Собирает мельницу'}
]
export type PetPlan={nature?:import('./land').Cue;site?:number;workshop?:Workshop;zones:number[];origins:number[];other:number;job:number}
export type EventKind='routine'|'call'|'all'|'walk'|'pair'|'meet'
export type HouseEvent={plan?:PetPlan;at:number;place:number;origin:number;actor:number;action:number;kind:EventKind}
export type Broadcast={minds?:(PetMind|null)[];now:number;events:HouseEvent[];base:number;layouts?:Record<number,number>}
export const commands=['','У плиты','Ужин','Садовник','Сказка','Сон','Победа','Танцы','Наклон','Полоса','Музыка','Качели','Горка','Песочница','Батут','Снежки','Санки','Коньки']
export type Point=[number,number,number]
export function seconds(sync:Broadcast,local:number){
  return Math.max(0,(sync.now+local-sync.base-sync.events[0].at)/1000)
}
export function line(points:Point[],duration:number){
  const distances=points.map(([x,y,z],i)=>{
    const [a,b,c]=points[Math.max(0,i-1)]
    return Math.hypot(x-a,y-b,z-c)
  })
  const total=distances.reduce((a,b)=>a+b,0)
  const length=Math.min(duration,total/3.6)
  return (time:number)=>{
    const stride=length?total*Math.min(1,Math.max(0,time)/length):0
    if(time>=length)return {point:points.at(-1)!,yaw:0,stride,moving:false}
    let left=stride
    for(let i=1;i<points.length;i++){
      const d=distances[i]
      if(left<d){
        const [x,y,z]=points[i-1],[a,b,c]=points[i],k=left/d
        const point:Point=[x+(a-x)*k,y+(b-y)*k,z+(c-z)*k]
        return {point,yaw:Math.atan2(a-x,c-z),stride,moving:time>=0}
      }
      left-=d
    }
    return {point:points.at(-1)!,yaw:0,stride,moving:false}
  }
}
export function commonGuests<T extends {token:string}>(guests:T[],mine:T[],visible:boolean){
  return [...guests,...(visible?mine:[])].filter(g=>g.token).sort((a,b)=>a.token<b.token?-1:a.token>b.token?1:0).slice(0,3)
}
