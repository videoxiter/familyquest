import {extension} from './layoutArt'
import {originals,type Layouts} from '../lib/homeLayout'
import {wings,grounds} from './homeWings'
import {outdoors} from '../lib/homeWorld'
import {chores} from './homeChores'
import * as T from 'three'
import {upgrades,level,stair,spot,type Bedding,type Home} from '../lib/homeWorld'

const cream=0xffefc6,wood=0x9b5038,dark=0x492e46,peach=0xf6b167,
  red=0xe34c53,green=0x218879,mint=0x81daca,blue=0x4267be,yellow=0xffc442,
  plum=0x9964bf,pink=0xf289a6,snow=0xfffaff
const colors=[red,yellow,mint,plum,blue,pink]
export function buildHouse(scene:T.Scene,h:Home,season:number,beds:Bedding[],night:boolean,items:number[],layouts:Layouts,editing:number){
  const owned=items
  items=items.filter(id=>!layouts[1]?.cells.some(v=>v%20===13+originals.indexOf(id)&&originals.includes(id)))
  const group=new T.Group()
  scene.add(group)
  const outside=new T.Group(),orchard=new T.Group()
  group.add(outside);outside.add(orchard)
  const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(1,14,9)
  const drum=new T.CylinderGeometry(1,1,1,18),cone=new T.ConeGeometry(1,1,16)
  const matte=new T.MeshStandardMaterial({roughness:.88})
  const batches=new Map<T.BufferGeometry,{matrix:T.Matrix4;color:T.Color}[]>()
  let transform:T.Matrix4|undefined
  function shape(geo:T.BufferGeometry,c:number,x:number,y:number,z:number,w:number,b:number,d:number,r=0){
    const matrix=new T.Matrix4().makeRotationZ(r).scale(new T.Vector3(w,b,d)).setPosition(x,y,z)
    if(transform)matrix.premultiply(transform)
    const batch=batches.get(geo)??[]
    batch.push({matrix,color:new T.Color(c)})
    batches.set(geo,batch)
  }
  const box=(c:number,x:number,y:number,z:number,w:number,b:number,d:number,r=0)=>shape(cube,c,x,y,z,w,b,d,r)
  const oval=(c:number,x:number,y:number,z:number,w:number,b=w,d=w)=>shape(sphere,c,x,y,z,w,b,d)
  const cyl=(c:number,x:number,y:number,z:number,w:number,b:number)=>shape(drum,c,x,y,z,w,b,w)
  const tip=(c:number,x:number,y:number,z:number,w:number,b:number)=>shape(cone,c,x,y,z,w,b,w)
  const winter=season===0
  const leaf=[0x287a73,0x68bb74,0x37996a,0xe57938][season]
  const ground=[0xe9f7ff,0xa0d676,0x78bf71,0xe3ae59][season]
  const light=night?0xffba70:0x9de8ff
  function bear(x:number,y:number,z:number,c:number){
    oval(c,x,y+.24,z,.24,.31,.2);oval(c,x,y+.56,z,.32,.28,.23)
    for(const s of [-1,1]){
      oval(c,x+s*.23,y+.77,z,.108)
      oval(dark,x+s*.121,y+.61,z+.208,.038)
      oval(cream,x+s*.17,y+.09,z+.12,.105)
    }
    oval(cream,x,y+.49,z+.215,.135,.09,.07);oval(dark,x,y+.52,z+.285,.046)
  }
  function bookcase(x:number,y:number){
    box(wood,x,y,-2.16,2.52,.14,.64)
    for(let i=0;i<8;i++){
      const height=.53+i%3*.128
      box(colors[i%6],x-1.04+i*.294,y+.07+height/2,-2.16,.27,height,.42)
      box(cream,x-1.04+i*.294,y+.27,-1.94,.27,.055,.04)
    }
  }
  function windowAt(x:number,y:number){
    box(wood,x,y,-2.71,2.45,2.24,.21)
    box(light,x,y,-2.56,2.19,2,.12)
    box(cream,x,y,-2.45,.11,2,.1);box(cream,x,y,-2.45,2.25,.1,.1)
    box(cream,x,y-1.16,-2.37,2.72,.17,.58)
    for(const s of [-1,1])box(0xe97869,x+s*1.14,y+.12,-2.34,.34,2.46,.21,s*.08)
  }
  // Timber frame and cutaway floors
  box(0x714441,0,-.58,3,22.94,1.02,16)
  const extra=2*Math.max(0,...Object.entries(layouts).map(([k,v])=>Number(k)===5?0:v.cells.length/4))
  box(ground,4,-.105,3+extra/2,47,.18,15.92+extra)
  if(extra)box(0x714441,0,-.58,11+extra/2,22.94,1.02,extra)
  box(wood,0,4.92,-3.12,22,10.22,.44)
  for(const [x,y,c] of [[-6.5,0,0x267d80],[6.5,0,0xf3b465],[-6.5,level,0x7267a6],[6.5,level,0x438bbc],[0,0,0x585175],[0,level,0x524569]]){
    const width=x?8.6:4.45
    box(c,x,y+2.48,-2.87,width,4.95,.16)
    for(let i=0;i<10;i++)if(x||!y||i<4||i>7)box(i%2?0xefaa71:0xe79860,x,y-.14,-2.61+i*.54,width,.27,.539)
    box(cream,x,y+.17,-2.67,width,.28,.15)
    if(x)for(let i=0;i<6;i++)box(0xffffff,x-3.54+i*1.42,y+4.41,-2.75,.084,.25,.1)
  }
  for(const x of [-10.87,-2.23,2.23,10.87]){
    box(wood,x,4.95,-2.5,.27,10.16,.56)
    box(peach,x,4.95,-2.13,.14,10.1,.2)
    for(const y of [0,5])box(wood,x,y+2.46,-1.78,.21,4.9,2.08)
  }
  for(const y of [0,5,10]){
    box(wood,0,y-.16,2.77,22.13,.36,.25)
    box(cream,0,y-.07,2.93,22,.074,.08)
  }
  for(const [i,[x,y,z]] of stair.entries()){
    if(!i)continue
    box(wood,x,y-.21,z,.315,.422,1.61)
    box(peach,x,y-.043,z,.342,.086,1.7)
    if(i%2===0)box(cream,x,y+.42,z-.77,.09,.91,.09)
  }
  box(wood,0,level/2+.92,-.22,6.6,.15,.18,.872)
  for(let i=0;i<25;i++){
    const x=(i-12)*.91
    box(i%2?0xad3f4b:0xc95152,x,10.22,-.13,.94,.55,6.44)
    if(winter)oval(snow,x,10.54,0,.68,.19,3.25)
    if(h.lights)oval(colors[i%6],x,9.78,3.04,.135)
  }
  for(let i=0;i<14;i++)box(i%2?0xa54443:0xb74d47,0,10.1+i*.141,2.95,4.52-i*.304,.15,.29)
  for(const s of [-1,1])box(winter?snow:wood,s*1.17,11.12,3.16,3.34,.24,.46,-s*.75)
  oval(wood,0,10.79,3.24,.704,.704,.13)
  oval(yellow,0,10.79,3.36,.584,.584,.115)
  box(cream,0,10.79,3.49,1.21,.084,.08)
  box(cream,0,10.79,3.49,.084,1.21,.08)
  box(wood,-7.2,10.93,-1.33,1.07,1.84,1.1);box(cream,-7.2,11.86,-1.33,1.38,.25,1.36)
  // Living room
  windowAt(-8.99,2.91)
  box(red,-6.14,1.24,-2,2.63,2.48,1.34);box(dark,-6.14,.91,-1.29,1.95,1.82,.12)
  box(cream,-6.14,2.53,-2,3.11,.26,1.75)
  for(let i=0;i<5;i++)tip(i%2?yellow:0xff6b18,-6.84+i*.35,.46,-1.05,.26,.88+i%3*.24)
  oval(mint,-6.36,.018,1.17,3.1,.04,1.29)
  if(items.includes(1)){
    box(red,-9,.98,-.84,1.91,1.96,.5);box(0xf47968,-9,.51,-.08,1.98,.83,1.56)
    for(const s of [-1,1])box(red,-9+s*.89,.98,-.11,.36,.61,1.55)
  }
  if(items.includes(4))bookcase(-3.64,3.16)
  if(items.includes(7))bear(-5.84,2.66,-1.74,peach)
  if(items.includes(6))oval(plum,-4.58,.16,.28,.7,.21,.53)
  if(items.includes(5)){cylClock()}
  function cylClock(){
    oval(wood,-6.16,3.88,-2.6,.69,.69,.13);oval(cream,-6.16,3.88,-2.45,.58,.58,.09)
    box(dark,-6.05,4,-2.31,.064,.39,.07,-.71)
    box(dark,-6.31,3.88,-2.3,.32,.061,.07)
  }
  if(items.includes(2)){cyl(red,-8.22,1.97,-2.19,.25,.42);oval(green,-8.22,2.44,-2.19,.31,.45,.28)}
  if(items.includes(3)){cyl(wood,-10.16,1.48,-.62,.052,2.96);cyl(yellow,-10.16,2.93,-.62,.42,.69)}
  if(items.includes(8)){cyl(yellow,-6.94,2.94,-1.9,.12,.58);oval(yellow,-6.94,3.28,-1.9,.31)}
  if(winter){
    cyl(wood,-3.52,.43,-1,.21,.86)
    for(let i=0;i<3;i++)tip(i%2?green:0x116c61,-3.52,1.27+i*.81,-1,1.12-i*.2,1.82)
    oval(yellow,-3.52,3.94,-1,.24)
    for(let i=0;i<12;i++)oval(colors[i%6],-3.52+Math.sin(i*2.7)*(.86-i*.046),.79+i*.2,-.25-i*.038,.103)
  }
  // Kitchen
  windowAt(6.32,3.09)
  box(mint,3.67,1.95,-1.84,1.94,3.9,1.7)
  box(cream,3.67,2.73,-.95,1.93,.11,.08)
  for(const y of [1.97,3.28])box(dark,4.32,y,-.92,.1,.55,.13)
  box(green,7.53,.81,-1.91,5.63,1.62,1.51)
  for(let i=0;i<4;i++){
    const x=5.46+i*1.36
    box(i===1?dark:mint,x,.83,-1.11,1.25,1.43,.13)
    box(cream,x,1.28,-1,.49,.079,.13)
  }
  box(cream,7.52,1.65,-1.87,5.89,.16,1.83)
  cyl(dark,6.82,1.78,-1.64,.66,.1);cyl(red,6.82,2.1,-1.64,.57,.6)
  cyl(cream,6.82,2.42,-1.64,.52,.06)
  for(let i=0;i<3;i++){
    const x=8.27+i*.76
    box(wood,x,3.54,-2.4,.74,1.4,.73)
    box(peach,x,3.54,-1.99,.64,1.29,.1);oval(cream,x,3.17,-1.91,.068)
    if(!h.effects?.dishes)oval(colors[i],x,1.93,-1.83,.24)
  }
  for(const x of [5.06,8.2])box(wood,x,.52,.18,.17,1.04,.21)
  box(wood,6.64,1.05,.17,4.33,.21,1.32)
  box(cream,6.64,1.18,.17,3.98,.08,1.36)
  for(let i=0;i<4;i++){cyl(mint,5.26+i*.94,1.27,.23,.337,.06)
    if(h.dish)oval(h.dish==='soup'?0xff8c32:peach,5.26+i*.94,1.37,.23,.25,.12,.25)}
  // Upper landing
  for(const side of [-1,1]){
    box(wood,side*.88,7.63,-2.62,1.34,1.48,.21)
    box(cream,side*.88,7.63,-2.47,1.19,1.34,.11)
    oval(side===1?red:yellow,side*.88,7.84,-2.37,.37,.37,.08)
    tip(green,side*.88,7.39,-2.25,.44,.73)
  }
  // Upstairs
  windowAt(-6.48,8.03)
  const bedding=[0xdb6c89,0x4ab7a9,0x926bd3]
  beds.forEach((v,i)=>{
    const [x,y,z]=spot(3,i)
    box([wood,cream,blue][v.bed],x,y+.32,z,1.84,.64,2.85)
    box([wood,cream,blue][v.bed],x,y+.89,z-1.32,1.84,1.6,.18)
    box(cream,x,y+.67,z,1.78,.26,2.68)
    oval([cream,mint,yellow][v.pillow],x,y+.86,z-.89,.71,.22,.46)
    box(bedding[v.blanket],x,y+.88,z+.79,1.82,.36,1.18)
    box(snow,x,y+1.06,z+.36,1.85,.1,.23)
    if(v.toy!==2)bear(x+.62,y+.82,z-.89,v.toy===0?peach:pink)
    cyl(wood,x-.69,y+1.92,z-1.35,.052,.7)
    oval([yellow,mint,pink][v.lamp],x-.69,y+2.34,z-1.35,.245)
  })
  bookcase(-9.13,8.26)
  oval(cream,-3.73,8.55,-2.48,.65,.65,.12)
  oval(0x7267a6,-3.49,8.74,-2.29,.55,.55,.13)
  bookcase(4.21,8.04)
  windowAt(8.92,8.18)
  for(let i=0;i<6;i++){
    box(colors[i],3.09+i*.65,5.37,-1.66,.63,.74,1)
    if(i%2)box(colors[5-i],3.09+i*.65,6.11,-1.66,.64,.74,1)
  }
  if(h.piano){
    box(dark,8.54,6.12,-1.87,3.2,2.24,1.34)
    for(let i=0;i<13;i++){
      box(cream,7.21+i*.22,6.28,-.85,.207,.19,.81)
      if(i%4)box(dark,7.32+i*.22,6.43,-1.02,.12,.16,.46)
    }
  }else{cyl(red,8,5.54,-1.42,.84,1.08);cyl(cream,8,6.12,-1.42,.86,.12)}
  for(let i=0;i<8;i++)for(let j=0;j<3;j++)box(colors[(i+j*2)%6],3.24+i*.94,5.025,.39+j*.82,.9,.052,.79)
  function bake(parent:T.Group){
    for(const [geo,rows] of batches){
      const mesh=new T.InstancedMesh(geo,matte,rows.length)
      rows.forEach(({matrix,color},i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
      parent.add(mesh)
    }
    batches.clear()
  }
  if(h.done>=upgrades[0][0])for(const [x,y] of [[-9,1.79],[6.36,2.1],[-6.48,6.91],[8.92,7.02]]){
    box(wood,x,y,-2.02,1.96,.28,.45)
    for(let i=0;i<5;i++){
      const tx=x-.76+i*.38
      cyl(green,tx,y+.28,-1.92,.034,.36)
      oval(colors[i],tx,y+.48+i%2*.1,-1.92,.17)
      oval(yellow,tx,y+.48+i%2*.1,-1.777,.077)
    }
  }
  if(h.done>=upgrades[2][0]){
    box(wood,0,8.48,-1.99,1.37,1.89,.52)
    for(const s of [-1,1])box(red,s*.42,9.43,-1.92,1.24,.19,.94,-s*.55)
    oval(cream,0,8.35,-1.69,.55,.55,.07)
    box(dark,0,8.54,-1.6,.062,.41,.06)
    box(dark,.131,8.43,-1.6,.31,.06,.06,.59)
    oval(yellow,0,9.14,-1.61,.21)
    tip(peach,0,9.12,-1.37,.1,.14)
    for(const s of [-1,1])oval(dark,.082*s,9.2,-1.41,.039)
  }
  chores({box,oval,cyl},h.effects??{})
  wings({box,oval,cyl,tip})
  bake(group)
  const additions=new Map<number,T.Group>()
  for(const [key,room] of Object.entries(layouts)){
    const zone=Number(key)
    if(!room.cells.length)continue
    const part=new T.Group()
    part.userData.zone=zone
    additions.set(zone,part)
    group.add(part)
    const cells=room.cells.map(v=>v%20>=13&&!owned.includes(originals[v%20-13])?0:v)
    extension(zone,cells,ground,{box,oval,cyl,tip},(x,y,z,angle)=>{
      transform=new T.Matrix4().makeRotationY(angle).setPosition(x,y,z)
    },editing===zone)
    transform=undefined
    bake(part)
  }
  // Snow or grass, garden and play yard
  for(let i=0;i<30;i++){
    const x=-10.89+i*.75
    if(Math.abs(x-1)>1.65&&(!layouts[5]?.cells.length||Math.abs(x)>6))box(cream,x,.36,10.64,.42,.83,.14)
  }
  for(const x of [-19,19])for(let i=0;i<10;i++)box(cream,x,.47,3.54+i*.73,.14,1,.43)
  for(const x of [-7.3,6.96])box(wood,layouts[5]?.cells.length?Math.sign(x)*8.55:x,.37,10.62,layouts[5]?.cells.length?5:8.52,.12,.19)
  for(let i=0;i<9;i++)oval(0xd3aaa1,1+Math.sin(i)*.27,.018,3+i*.86,.64,.04,.35)
  for(const x of [-9.97,-8.22]){
    box(wood,x,1.56,5.25,.17,3.11,.22)
    box(cream,x,2.1,5.25,.06,2.1,.08)
  }
  box(red,-9.1,3.19,5.25,2.22,.25,.32)
  for(const x of [-6.72,-5.78])box(blue,x,1.16,4.47,.16,2.31,.17)
  for(let i=0;i<5;i++)box(yellow,-6.25,.33+i*.46,4.44,1,.14,.16)
  for(let i=0;i<15;i++)box(i%2?0xe84c45:red,-6.25,2.32-i*.15,4.59+i*.182,1.23,.19,.28)
  box(peach,-8,.14,8.43,3.31,.28,2.28)
  for(const x of [-9.7,-6.31])box(wood,x,.21,8.43,.17,.4,2.46)
  for(const z of [7.28,9.58])box(wood,-8,.21,z,3.49,.4,.18)
  cyl(red,-9.06,.56,8.7,.32,.6);tip(yellow,-7.12,.66,8.14,.43,.84)
  cyl(mint,-3.6,.38,7.67,1.44,.52);cyl(dark,-3.6,.68,7.67,1.24,.11)
  for(const x of [-4.56,-2.62])box(blue,x,.23,7.67,.18,.46,.18)
  oval(winter?0x80d4f9:0x9aca70,-1.62,.02,4.73,2.37,.06,1.79)
  if(winter){
    for(let i=0;i<3;i++)oval(snow,-3.73,.67+i*.82,4.26,.74-i*.14)
    cyl(dark,-3.73,2.84,4.26,.38,.49);cyl(dark,-3.73,2.62,4.26,.52,.11)
    for(const s of [-1,1])oval(dark,-3.73+s*.16,2.39,4.68,.064)
    oval(0xff7926,-3.73,2.24,4.75,.081,.087,.2);cyl(red,-3.73,1.89,4.26,.5,.16)

  }
  bake(outside)
  const gate=new T.Group()
  outside.add(gate)
  for(const s of [-1,1]){
    if(h.done>=upgrades[1][0])for(const z of [4,6.6,9.2]){
      const x=1+s*1.04
      cyl(wood,x,.43,z,.073,.86)
      cyl(cream,x,.94,z,.163,.39)
      tip(red,x,1.25,z,.26,.29)
    }
    if(h.done>=upgrades[3][0]){
      cyl(wood,1+s*1.32,1.35,10.48,.105,2.7)
      for(let i=0;i<=8;i++){
        const a=i*Math.PI/16,x=1+s*1.32*Math.cos(a),y=2.61+.84*Math.sin(a)
        oval(green,x,y,10.48,.26)
        oval(i%2?pink:yellow,x,y,10.69,.15)
      }
    }
  }
  bake(gate)
  chores({box,oval,cyl},h.effects??{},true)
  grounds({box,oval,cyl,tip},h.done,winter)
  bake(outside)
  for(const x of [3.39,5.44]){
    cyl(wood,x,1.23,4.11,.23,2.46)
    for(let i=0;i<3;i++){
      const tx=x+(i-1)*.52,ty=2.52+(i%2)*.73
      oval(leaf,tx,ty,4.11,.92,.94,.87)
      if(winter)oval(snow,tx,ty+.51,4.1,.88,.51,.88)
      if(!winter&&!(season===3&&h.picked.includes('apple')))
        oval(season===1?pink:red,tx,ty,4.95,.16)
    }
  }
  if(season===3&&!h.picked.includes('mushroom'))for(let i=0;i<4;i++){
    cyl(cream,3+i*.54,.28,5.6,.116,.52);oval(wood,3+i*.54,.57,5.6,.27,.15,.26)
  }
  if(h.greenhouse){
    box(0x71c4bb,8.38,1.56,3.06,4.51,3.12,.15)
    for(let i=0;i<5;i++){
      const x=6.13+i*1.12
      box(cream,x,1.55,3.31,.088,3.1,.09)
      if(i<4){cyl(wood,x+.52,.35,3.72,.38,.67);oval(leaf,x+.52,1.17,3.72,.4,.74,.36)}
    }
    for(const x of [6.19,10.57])box(cream,x,1.49,5.49,.15,3,.18)
    box(mint,8.38,3.08,4.16,4.72,.22,2.96)
    for(const s of [-1,1])box(cream,8.38+s*1.14,3.59,5.61,2.54,.18,.19,-s*.43)
  }
  bake(orchard)
  for(let i=0;i<2;i++){
    const x=4.83+i*3.86
    box(wood,x,.24,8.95,3.62,.48,2.02)
    box(0x623936,x,.49,8.95,3.39,.09,1.81)
    if(h.seed)for(let j=0;j<3;j++){
      const tx=x+(j-1)*1.02,size=h.seconds===null?.38:h.seconds>0?.66:1
      oval(green,tx-.11,.63+.35*size,9,.14*size,.44*size,.17)
      oval(leaf,tx+.16,.66+.35*size,9,.18*size,.35*size,.2)
      if(h.seconds===0)oval(h.seed==='berry'?red:h.seed==='carrot'?0xff9734:0xf9b52b,tx,.76,9.19,.36,h.seed==='carrot'?.42:.28,.28)
    }
  }
  bake(outside)
  for(let i=0;i<22;i++){
    const x=-19+i*1.8,z=-6-i%3
    cyl(wood,x,1,z,.23,2)
    for(let j=0;j<3;j++){tip(leaf,x,2.3+j*1.52,z,2.04-j*.38,3.54)
      if(winter)tip(snow,x,2.84+j*1.52,z,1.69-j*.38,3.04)}
  }
  bake(group)
  const moving=(g:T.BufferGeometry,c:number,w:number,b:number,d:number)=>{
    const mesh=new T.Mesh(g,new T.MeshBasicMaterial({color:c}))
    mesh.scale.set(w,b,d);group.add(mesh);return mesh
  }
  const sled=moving(cube,red,1.32,.19,1.03)
  const runners=[-1,1].map(()=>moving(cube,wood,.09,.28,1.38))
  const swing=moving(cube,0xfa6a58,1.43,.16,.78)
  const ropes=[-1,1].map(()=>moving(cube,0xfed46a,.056,2.42,.056))
  const steam=Array.from({length:6},()=>moving(sphere,cream,.08,.08,.08))
  const plates=Array.from({length:4},()=>moving(sphere,0xf69a41,.265,.14,.24))
  const aroma=Array.from({length:3},()=>moving(sphere,0xffcf6e,.061,.071,.061))
  const smoke=Array.from({length:4},()=>moving(sphere,0xf0f0ff,.19,.19,.19))
  const dream=Array.from({length:5},(_,i)=>moving(sphere,colors[i],.14,.14,.14))
  const stars=Array.from({length:5},(_,i)=>{
    const g=new T.Group()
    for(let n=0;n<5;n++){
      const point=moving(cone,i===0?0xffde57:colors[i],.119,.32,.084)
      point.rotation.z=n*2*Math.PI/5
      point.position.set(-Math.sin(point.rotation.z)*.146,Math.cos(point.rotation.z)*.146,0)
      g.add(point)
    }
    group.add(g);return g
  })
  const snowball=moving(sphere,snow,.24,.24,.24)
  const flakes=Array.from({length:68},()=>moving(winter?sphere:cube,winter?snow:season===3?0xff9635:0x83dcff,.062,winter?.062:season===3?.16:.36,.056))
  outside.add(sled,...runners,swing,...ropes,snowball,...flakes)
  const textiles=Array.from({length:10},(_,i)=>moving(sphere,colors[i%6],.19,.137,.09))
  function animate(t:number,weather:boolean,activity:string,zone:number,washing=false,offset=0,cinematic=false){
    outside.position.z=offset
    for(const [n,g] of additions){
      g.visible=!cinematic&&(zone===0||n===zone)
      if(n===5)g.position.z=offset
    }
    textiles.forEach((v,i)=>{
      const a=i*1.257+(washing?t*5:0)
      v.position.set((i<5?13:15.28)+.48*Math.sin(a),1.11+.48*Math.cos(a),-.46)
      v.rotation.z=-a
    })
    outside.visible=zone===0||outdoors(zone)
    orchard.scale.y=zone===0?.52:1
    orchard.position.z=zone===0?1.64:0
    sled.visible=winter
    sled.position.set(-5.4,.32,6.6+(activity==='Санки'?.45*Math.sin(t*3):0))
    runners.forEach((v,i)=>{v.visible=winter;v.position.set(-5.4+(i-.5)*1.06,.15,sled.position.z)})
    const sw=Math.sin(t*2.7)*.51
    swing.position.set(-9.1,3.13-2.42*Math.cos(sw),5.25+2.42*Math.sin(sw))
    ropes.forEach((rope,i)=>{
      rope.position.set(-9.1+(i-.5)*1.27,3.13-1.21*Math.cos(sw),5.25+1.21*Math.sin(sw))
      rope.rotation.x=-sw
    })
    plates.forEach((p,i)=>{
      p.visible=activity==='Ужин'&&!h.dish
      p.position.set(5.26+i*.94,1.36,.23)
    })
    aroma.forEach((p,i)=>{
      p.visible=activity==='У плиты'||activity==='Ужин'||!!h.dish
      p.position.set(6.32+i*.41+.14*Math.sin(t*5+i),2.57+((t+i*.54)%1.69),-1.42)
    })
    stars.forEach((s,i)=>{
      s.visible=activity==='Сказка'||activity==='Сон'
      s.rotation.z=t*.92+i
      s.position.set(-6.48+3.22*Math.cos(t*.54+i*1.26),8.06+.6*Math.sin(t+i),1.01)
    })
    steam.forEach((p,i)=>{
      p.visible=!!h.dish||activity==='Ужин'||activity==='У плиты'
      const a=(t+i/3)%2
      p.position.set(6.82+Math.sin(a*4+i)*.26,2.51+a,-1.6);p.scale.setScalar(.041+a*.056)
    })
    smoke.forEach((p,i)=>{
      const a=(t*.68+i)%4
      p.position.set(-7.2+a*.52,12.12+a*.44,-1);p.scale.setScalar(.15+a*.063)
    })
    flakes.forEach((p,i)=>{
      p.visible=weather
      p.position.set(Math.sin(i*31)*19+.41*Math.sin(t+i),13-((i*.795+t*(winter?1.42:season===3?2:8))%13),3+i%8)
      p.rotation.z=season===3?Math.sin(t*3+i):-.12
    })
    dream.forEach((p,i)=>{
      p.visible=activity==='Сказка'||activity==='Сон'
      p.position.set(-6.47+2.65*Math.cos(t+i*1.26),8.43+.75*Math.sin(t*2+i),.92)
    })
    snowball.visible=activity==='Снежки'
    const k=(Math.sin(t*4)+1)/2
    snowball.position.set(-2.16+3*k,1.02+6*k*(1-k),5.37)
  }
  return {animate,swing,extra,gate,dispose(){
    group.traverse(o=>{if(o instanceof T.InstancedMesh)o.dispose();else if(o instanceof T.Mesh)o.material.dispose()})
    for(const geo of [cube,sphere,drum,cone])geo.dispose()
    matte.dispose();scene.remove(group)
  }}
}
