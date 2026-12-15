import {projects,progress,wingCenters} from '../lib/homeWorld'

type Draw={
  box:(c:number,x:number,y:number,z:number,w:number,h:number,d:number,r?:number)=>void
  oval:(c:number,x:number,y:number,z:number,w:number,h?:number,d?:number)=>void
  cyl:(c:number,x:number,y:number,z:number,r:number,h:number)=>void
  tip:(c:number,x:number,y:number,z:number,r:number,h:number)=>void
}
const milk=0xfff3d9,ink=0x32304e,rose=0xef516c,sky=0x69daed,leaf=0x299864,
  plum=0x8651bc,oak=0x914932,honey=0xffbf39,teal=0x167f86,apricot=0xf19657
const swatches=[rose,honey,sky,plum,leaf]
export function wings({box,oval,cyl}:Draw){
  for(const [i,x] of wingCenters.slice(0,5).entries()){
    const y=i===2||i===3?5:0
    box([0x4d83a4,0x8097cb,0x2da4ae,0x3b827a,0xb85d57][i],x,y+2.42,-3,8,4.96,.21)
    for(let n=0;n<10;n++)box(n%2?0xf9bd87:0xea9b69,x,y-.13,-2.61+n*.54,7.99,.26,.538)
    for(const s of [-1,1])box(oak,x+s*3.93,y+2.46,-1.85,.13,4.96,2)
    box(oak,x,y-.17,2.77,8,.35,.27)
    box(milk,x,y+4.64,-2.79,7.89,.13,.19)
    if(i>=2){
      box(oak,x,y+5,0,8.1,.32,6.12)
      for(let j=0;j<16;j++)box(j%2?rose:0xbb414b,x-3.75+j*.5,y+5.23,0,.495,.21,6.1)
    }
    oval(i%2?0x7cb6b7:0xf67c83,x,y+.035,1,3.55,.055,1.18)
    for(let j=0;j<3;j++){
      const tx=x-2.8+j*2.8
      cyl(ink,tx,y+4.55,-.4,.035,.67)
      cyl(honey,tx,y+4.21,-.4,.34,.23)
      oval(milk,tx,y+4.08,-.4,.18)
    }
  }
  // Прихожая с вешалкой, сапогами и дубовой дверью.
  box(oak,-17,1.98,-2.7,2.43,3.96,.29)
  box(teal,-17,1.91,-2.5,2.09,3.82,.14)
  oval(milk,-17,2.84,-2.38,.71,.71,.06)
  oval(sky,-17,2.84,-2.31,.59,.59,.06)
  oval(honey,-16.22,1.63,-2.21,.13)
  box(oak,-13.55,3.41,-2.48,4.17,.23,.3)
  for(let i=0;i<4;i++){
    const x=-15.06+i*1.01
    oval(honey,x,3.38,-2.29,.115)
    box(swatches[i],x,2.49,-2.25,.62,1.41,.4)
    for(const s of [-1,1]){
      box(swatches[i],x+s*.34,2.66,-2.21,.21,.76,.32,s*.28)
      oval(swatches[i],x+s*.18,.22,-1.41,.18,.19,.4)
      cyl(swatches[i],x+s*.18,.41,-1.6,.18,.44)
    }
    box(milk,x,2.47,-2,.033,1.26,.04)
  }
  // Прачечная.
  for(const x of [13,15.28]){
    box(milk,x,1.32,-1.69,2.16,2.63,1.82)
    box(teal,x,2.28,-.75,2,.48,.12)
    for(let i=0;i<3;i++)oval(swatches[i],x-.68+i*.31,2.28,-.67,.09)
    oval(milk,x+.63,2.28,-.66,.19,.19,.08)
    oval(ink,x,1.11,-.72,.92,.92,.14)
    oval(sky,x,1.11,-.6,.73,.73,.12)
    cyl(rose,x,2.98,-1.7,.3,.68);cyl(milk,x,3.41,-1.7,.16,.2)
  }
  for(let i=0;i<7;i++)box(i%2?honey:apricot,17.74,.19+.17*i,-1.08,1.57,.14,1.16)
  for(let i=0;i<4;i++)oval(swatches[i],17.22+i*.32,1.39,-1,.29)
  // Ванная.
  for(let i=0;i<16;i++)for(let j=0;j<4;j++)box((j+i)%2?sky:milk,-18.75+i*.5,5.25+j*.5,-2.81,.48,.48,.09)
  for(const x of [-17,-13]){
    oval(milk,x,8.24,-2.64,1.13,1.16,.11)
    oval(sky,x,8.24,-2.49,.97,1,.08)
    box(milk,x-.43,8.38,-2.36,.1,.76,.04,-.55)
    box(teal,x,5.78,-1.84,2.87,1.54,1.44)
    oval(milk,x,6.61,-1.7,1.52,.23,.88)
    oval(sky,x,6.76,-1.62,1.16,.11,.68)
    box(ink,x,6.99,-2.26,.1,.66,.1)
    box(ink,x,7.29,-2.05,.1,.09,.49)
    cyl(rose,x+1.16,6.97,-1.51,.175,.42)
    for(let j=0;j<2;j++)box(j?honey:leaf,x+1.12+j*.12,7.34,-1.5,.075,.68,.069,j?.16:-.16)
  }
  // Учебная с доской, мелом и глобусом.
  box(honey,14.1,8.04,-2.65,4.86,2.55,.16)
  box(ink,14.1,8.04,-2.54,4.57,2.33,.12)
  for(let i=0;i<3;i++)box(milk,13.43+i*.63,8.26,-2.42,.51,.069,.05)
  box(milk,13.43,8.26,-2.42,.07,.5,.05)
  for(let i=0;i<5;i++)oval(swatches[i],12.85+i*.62,7.46,-2.41,.16)
  box(oak,15,6.28,-1.12,6.87,.22,1.52)
  for(const x of [12,18])box(oak,x,5.63,-1.11,.22,1.26,1.41)
  cyl(honey,17.43,6.76,-1.12,.13,.87)
  oval(sky,17.43,7.84,-1.12,1)
  for(let i=0;i<5;i++)oval(leaf,17.43+.58*Math.sin(i*2),7.84+.54*Math.cos(i*2),-.37,.28,.31,.16)
  for(let i=0;i<7;i++)box(swatches[i%5],12.02+i*.32,6.91,-1.1,.3,1+i%3*.2,.87)
  // Кладовая.
  for(let j=0;j<3;j++){
    const y=.5+j*1.26
    box(oak,23,y,-1.78,7.11,.16,1.27)
    for(let i=0;i<9;i++){
      const x=19.92+i*.77
      cyl(swatches[(i+j)%5],x,y+.47,-1.79,.321,.8)
      cyl(milk,x,y+.9,-1.79,.342,.103)
      box(milk,x,y+.46,-1.469,.37,.31,.06)
      oval(rose,x,y+.47,-1.41,.093)
    }
  }
}

export function grounds({box,oval,cyl,tip}:Draw,done:number,winter:boolean){
  const [feeder,gazebo,orchard,tree]=projects.map(p=>progress(done,p))
  for(const x of [-15,15]){
    for(let i=0;i<14;i++)box(milk,x-3.81+i*.58,.49,10.64,.41,.92,.16)
    for(let i=0;i<11;i++)oval(i%2?rose:honey,x-3.53+i*.68,.29,9.81,.23,.28,.25)
  }
  cyl(oak,-15,.08,5.76,3.55,.16)
  for(const s of [-1,1])for(const z of [4,7.5]){
    const h=.44+2.94*Math.min(1,gazebo*2)
    cyl(milk,-15+s*2.84,h/2,z,.129,h)
  }
  if(gazebo>=.5){
    tip(teal,-15,4.08,5.75,4.2,1.62)
    for(let i=0;i<12*gazebo;i++)oval(swatches[i%5],-18.1+i*.56,3.23,7.66,.144)
  }
  if(gazebo>=.75){
    cyl(oak,-15,.67,5.27,.28,1.14);cyl(apricot,-15,1.29,5.27,1.93,.19)
    for(let i=0;i<4;i++)cyl(swatches[i],-16.23+i*.81,1.58,5.55,.19,.41)
  }
  if(gazebo===1)oval(honey,-15,4.96,5.75,.29)
  if(feeder){
    cyl(oak,12,1,5,.11,2)
    box(apricot,12,2,5,1.36,.12,1.12)
    if(feeder>=.6)tip(rose,12,2.86,5,1.09,.86)
    if(feeder===1){oval(honey,12,2.35,5,.32);oval(ink,12.12,2.41,5.26,.06)}
  }
  for(let j=0;j<4;j++){
    const x=13.12+j*1.59
    const h=1+Math.min(1,orchard*4-j>0?orchard*4-j:0)*1.24
    cyl(oak,x,h/2,4.18,.18,h)
    oval(leaf,x,h+.19,4.18,.92,1.16,.98)
    if(winter)oval(milk,x,h+.88,4.18,.92,.61,.98)
    for(let i=0;i<Math.floor(orchard*6);i++)oval(rose,x+.57*Math.sin(i*2.31),h+.46*Math.cos(i*2.31),5,.176)
  }
  if(tree){
    box(oak,16.3,2.24,5.45,3.14,.18,1.27)
    for(let i=0;i<Math.floor(tree*9);i++)box(apricot,16.3,2.43+i*.2,5.47,2.78,.19,1.19)
    if(tree>.6)box(teal,16.3,3,6.09,.78,1.45,.09)
    if(tree===1){tip(rose,16.3,4.51,5.48,2.26,1.33);oval(honey,16.51,2.81,6.19,.079)}
  }
}
