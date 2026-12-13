import type { Effects,Effect } from '../lib/homeWorld'

type Shape=(c:number,x:number,y:number,z:number,w:number,h:number,d:number,r?:number)=>void
type Round=(c:number,x:number,y:number,z:number,w:number,h?:number,d?:number)=>void
type Draw={box:Shape;oval:Round;cyl:(c:number,x:number,y:number,z:number,w:number,h:number)=>void}
const white=0xfffbeb,dark=0x433d56,gold=0xffca43,teal=0x178b88,blue=0x5bcbe9,rose=0xf14665,wood=0xb67347
export function chores({box,oval,cyl}:Draw,e:Effects,outside=false){
  function each(key:Effect,render:(clean:boolean,i:number)=>void,limit=5){
    const row=e[key]
    if(!row)return
    for(let i=0;i<Math.min(limit,row.todo);i++)render(false,i)
    for(let i=0;i<Math.min(limit,row.review+row.finished);i++)render(true,i)
  }
  function shine(x:number,y:number,z:number){
    box(white,x,y,z,.077,.41,.068)
    box(gold,x,y,z,.31,.071,.061)
  }
  if(outside){
    each('trash',(clean,i)=>{
      const x=-2.21+i*.53
      if(clean){shine(x,.35,9.52);return}
      oval(dark,x,.35,9.53,.32,.41,.29)
      oval(dark,x,.82,9.53,.115,.139,.11)
      cyl(rose,x,.716,9.53,.11,.08)
    })
    each('yard',(clean,i)=>{
      if(clean)shine(.67, .24,3+i*1.41)
      else for(let j=0;j<3;j++)oval(j?wood:gold,.34+j*.54,.144,3.54+i*1.28+j*.15,.22,.07,.11)
    })
    each('garden',(clean,i)=>{
      const x=3.12+i*.57
      cyl(wood,x,.19,6.17,.23,.38)
      box(teal,x,.66,6.17,.065,.66,.068,clean?0:.56)
      if(clean){
        for(let j=0;j<5;j++)oval(i%2?rose:white,x+.16*Math.sin(j*1.257),1.04+.16*Math.cos(j*1.257),6.17,.124)
        oval(gold,x,1.04,6.31,.11)
      }else oval(0x9c9941,x-.24,.77,6.17,.21,.097,.14)
    })
    return
  }
  // The left basin holds outstanding portions, clean ones stand upright by the window.
  if(e.dishes){
    box(0x678090,5.48,1.76,-1.7,1.52,.23,1.27)
    box(0x233d51,5.48,1.892,-1.7,1.27,.05,1.02)
    box(blue,5.48,1.925,-1.7,1.17,.03,.92)
    box(0xc3deea,4.88,2.22,-2.16,.104,.98,.12)
    box(0xc3deea,5.11,2.71,-2.16,.56,.11,.12)
    box(0xc3deea,5.35,2.59,-2.16,.105,.27,.12)
    box(teal,8.94,1.84,-1.74,2.21,.2,1.12)
    box(blue,8.94,1.96,-1.74,2.12,.06,1.03)
    for(let i=0;i<7;i++)box(teal,7.98+i*.32,2.05,-1.27,.044,.22,.069)
    each('dishes',(clean,i)=>{
      if(clean){
        const x=8.13+i*.33
        oval(white,x,2.26,-1.76,.115,.51,.5)
        box(mint,x+.11,2.06,-1.31,.048,.42,.09)
        shine(x,2.89,-1.5)
      }else{
        const y=1.98+i*.137
        cyl(white,5.57,y,-1.54,.48,.104)
        cyl(0x2b7399,5.57,y+.047,-1.54,.495,.04)
        cyl(white,5.57,y+.078,-1.54,.47,.03)
        if(i===Math.min(6,e.dishes!.todo)-1){
          oval(wood,5.68,y+.101,-1.36,.18,.04,.14)
          oval(0x754028,5.42,y+.12,-1.66,.089)
          box(dark,5.62,y+.17,-1.38,.076,.044,1.12,.13)
          oval(0x879ca8,5.62,y+.17,-.87,.11,.056,.18)
        }
      }
    },6)
  }
  if(e.cooking)box(wood,6.61,1.32,.37,1.84,.12,.87)
  each('cooking',(clean,i)=>{
    if(clean){oval(0xfc9b3b,5.93+i*.33,1.51,.36,.19,.16,.28);oval(white,5.93+i*.33,1.63,.43,.045)}
  })
  if(e.shop){
    box(wood,9.95,.49,.21,1.14,.91,.96)
    for(let i=0;i<3;i++)box(0xe4a060,9.95,.21+i*.28,.72,1.18,.18,.05)
    for(const s of [-1,1])box(wood,9.95+s*.48,1.15,.18,.073,.72,.08)
    box(wood,9.95,1.52,.18,1.03,.095,.082)
  }
  each('shop',(clean,i)=>{if(clean)oval(i%2?rose:gold,9.61+i*.17,.98+(i%2)*.19,.25,.21)})
  for(const [key,y] of [['cleaning',.11],['upstairs',5.11]] as const)each(key,(clean,i)=>{
    const x=-9.62+i*1.53
    if(clean)shine(x,y+.22,2.27)
    else for(let j=0;j<3;j++)oval(0x865348,x+j*.27,y,2.17+Math.sin(j)*.25,.182,.065,.13)
  })
  each('bed',(clean,i)=>{
    const x=-9.36+i*2
    if(clean)shine(x,6.29,.82)
    else for(let j=0;j<3;j++)oval(0x8462b4,x-.5+j*.46,6.18,.68,.44,.21+j*.083,.37)
  },4)
  if(e.laundry)box(wood,-2.89,5.37,1.36,1.07,.75,1.02)
  each('laundry',(clean,i)=>{
    if(clean)box(i%2?mint:white,-2.91,5.84+i*.15,1.37,.91,.146,.78)
    else oval(i%2?rose:blue,-3.11+i*.09,5.76+i*.14,1.65,.36,.24,.31)
  })
  if(e.pet)cyl(rose,-3.17,.18,1.83,.56,.32)
  each('pet',(clean,i)=>{if(clean)oval(gold,-3.51+i*.17,.36,1.83,.125)})
  each('book',(clean,i)=>{
    box(i%2?rose:blue,clean?3.11+i*.45:4.08+i*1.12,clean?9.31:5.17,clean?-2.07:2.08,.64,.16,.55)
  })
  if(e.toys)box(wood,9.88,5.44,.32,1.22,.84,1)
  each('toys',(clean,i)=>oval(i%2?gold:rose,clean?9.49+i*.19:3.58+i*1.32,clean?5.95+i%2*.25:5.29,clean?.32:1.04,.25))
  each('paper',(clean,i)=>box(white,clean?-6.34:-8.77+i*1.18,clean?2.73+i*.068:.14,clean?-1.42:.89,.66,.06,.47))
  if(e.family)box(wood,-4.59,3.97,-2.21,1.13,1.12,.14)
  each('family',clean=>{
    if(clean)for(const side of [-1,1])box(rose,-4.59+side*.135,3.97,-2.07,.36,.63,.1,-side*.61)
  },1)
  each('home',(clean,i)=>oval(clean?gold:dark,-9.93+i*.53,clean?4.07:3.68,-1.94,.18),12)
}
const mint=0x82e0c3
