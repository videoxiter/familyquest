import * as T from 'three'
import type { Photo } from './Cabin'

export function interior(scene:T.Scene,house:Photo,toys:number[][]|null,birthday:boolean,zone:string,cards:number[]){
  const night=house.phase==='night', dusk=house.phase==='evening'
  const wood=0x733e34, honey=0xe79954, cream=0xffe6ad, gold=0xffc449, pine=0x12675b
  const red=0xc5394f, teal=0x208786, ink=0x242139
  const palette=[red,gold,teal,0xab66b3,cream]
  const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(1,16,12)
  const cylinder=new T.CylinderGeometry(1,1,1,24),cone=new T.ConeGeometry(1,1,28)
  const mats=new Map<number,T.Material>()
  function shape(parent:T.Object3D,g:T.BufferGeometry,c:number,x:number,y:number,z:number,a:number,b:number,d:number){
    let m=mats.get(c)
    if(!m){
      m=c<0?new T.MeshBasicMaterial({color:-c}):new T.MeshStandardMaterial({color:c,roughness:.82})
      mats.set(c,m)
    }
    const mesh=new T.Mesh(g,m)
    mesh.position.set(x,y,z);mesh.scale.set(a,b,d)
    parent.add(mesh)
    return mesh
  }
  function group(x:number,y:number,z:number){
    const g=new T.Group()
    g.position.set(x,y,z);scene.add(g)
    return g
  }
  function tools(g:T.Object3D){
    return {
      box:(c:number,x:number,y:number,z:number,w:number,h:number,d:number)=>shape(g,cube,c,x,y,z,w,h,d),
      ball:(c:number,x:number,y:number,z:number,w:number,h=w,d=w)=>shape(g,sphere,c,x,y,z,w,h,d),
      drum:(c:number,x:number,y:number,z:number,r:number,h:number)=>shape(g,cylinder,c,x,y,z,r,h,r),
      tip:(c:number,x:number,y:number,z:number,r:number,h:number)=>shape(g,cone,c,x,y,z,r,h,r),
    }
  }
  const {box,ball,drum,tip}=tools(scene)
  const shadowMat=new T.MeshBasicMaterial({color:0x32152a,transparent:true,opacity:.26,depthWrite:false})
  function shadow(x:number,z:number,w:number){
    const s=new T.Mesh(sphere,shadowMat)
    s.scale.set(w,.005,w*.51);s.position.set(x,.081,z);scene.add(s)
    return s
  }
  const sun=new T.DirectionalLight(dusk||night?0xffbb8a:0xffe6bc,night?.85:1.75)
  sun.position.set(-3,7,5)
  const fire=new T.PointLight(0xff833c,9,6)
  fire.position.set(.13,1.15,-1.23)
  scene.add(sun,fire,new T.HemisphereLight(night?0xaaaaff:0xfffaff,0xeabee5,night?1.13:1.72))
  box(wood,0,-.22,0,11.9,.4,7.8)
  for(let i=0;i<13;i++)box(i%2?0xb46948:0xbe764b,0,-.04,-3.6+i*.6,11.7,.08,.583)
  box(0x235562,0,2.77,-3.77,11.89,5.6,.24)
  for(const s of [-1,1]){
    box(wood,s*5.82,2.83,-3.6,.33,5.8,.4)
    for(let i=0;i<6;i++)box(i%2?wood:0x8e4b33,s*5.81,.18+i*.36,-.06,.22,.35,7.2)
    box(honey,s*5.81,2.2,-.06,.34,.13,7.35)
  }
  for(const y of [.23,5.56])box(honey,0,y,-3.54,11.94,.26,.33)
  for(let i=-5;i<=5;i++)box(0x25505b,i,2.86,-3.62,.043,5.1,.06)
  // Window with a miniature landscape behind the frame.
  const sky={morning:0xffbb87,day:0x83ceff,evening:0x9a82cc,night:0x23356e}[house.phase]
  box(-sky,-3.44,3.33,-3.49,3.58,2.94,.12)
  ball(-0xffefab,-4.41,4.16,-3.36,.37,.37,.052)
  for(let i=0;i<6;i++){
    const x=-4.89+i*.56
    tip(i%2?0x32717a:0x204655,x,2.48,-3.32,.42,1.33+i%3*.38).scale.z=.08
    tip(0xd0eeff,x,2.84+i%3*.12,-3.22,.25,.69).scale.z=.08
  }
  const flakes=toys?Array.from({length:32},(_,i)=>ball(-0xffffff,-5.06+(i*17%32)*.105,3,-3.16,.025+i%3*.009)):[]
  for(const x of [-5.24,-3.44,-1.64])box(wood,x,3.31,-3.1,.125,3.1,.19)
  for(const y of [1.84,3.31,4.78])box(honey,-3.44,y,-3.08,3.89,.137,.24)
  box(cream,-3.44,1.72,-3.02,4,.14,.52)
  // Chimney, split logs and animated fire.
  box(0x954538,0,2.67,-3.21,2.58,5.34,.73)
  for(let i=0;i<7;i++)for(let j=0;j<3;j++)
    box((i+j)%2?0xb65a41:0x994231,(j-1)*.84,2.72+i*.39,-2.83,.8,.36,.1)
  box(ink,0,1.06,-2.65,2.41,2.07,.6)
  box(wood,0,.115,-2.33,3.32,.23,1.93)
  for(const s of [-1,1])for(let i=0;i<4;i++)box(i%2?honey:0xd68153,s*1.22,.47+i*.49,-2.46,.54,.466,1.36)
  box(honey,0,2.26,-2.5,3.37,.27,1.56)
  box(cream,0,2.44,-2.5,3.52,.13,1.62)
  cards.slice(0,3).forEach((_,i)=>{
    const x=(i-1)*.92
    box(gold,x,2.85,-1.96,.736,.703,.087)
    box(0x224686,x,2.85,-1.898,.634,.606,.051)
    tip(pine,x,2.844,-1.824,.218,.441).scale.z=.064
    ball(-gold,x,3.073,-1.778,.053)
    box(cream,x,2.599,-1.824,.62,.079,.085)
  })
  for(const s of [-1,1])box(wood,0,.49,-1.96,1.64,.21,.23).rotation.z=s*.21
  const flames=Array.from({length:7},(_,i)=>ball(i%2?-0xffca38:-0xff6921,(i-3)*.204,.9,-2.04+i%2*.13,.19,.52,.16))
  if(!house.items[4])for(let i=0;i<22;i++){
    const a=i*Math.PI/11
    ball(i%3?pine:0x219574,.68*Math.cos(a),3.88+.68*Math.sin(a),-2.67,.208)
    if(i%3===0)ball(i%2?red:gold,.68*Math.cos(a),3.88+.68*Math.sin(a),-2.45,.094)
  }
  if(!house.items[4])for(const s of [-1,1])ball(red,s*.2,3.25,-2.41,.28,.16,.12).rotation.z=s*.4
  const bulbs=Array.from({length:29},(_,i)=>{
    const x=(i-14)*.393,y=5.31-.53*Math.abs(Math.sin(i*Math.PI/14))
    box(wood,x,y+.154,-2.36,.41,.035,.038).rotation.z=-.29*Math.cos(i*Math.PI/14)*(i<14?1:-1)
    return ball(-[0xffcd48,0xff7765,0xa5fff7][i%3],x,y,-2.36,.088)
  })
  for(const [r,c] of [[2.93,0x9d314a],[2.75,0xf5c273],[2.64,0x266e7a],[2.25,0x1e5869]])
    drum(c,0,.025+(3-r)*.034,1.12,r,.036).scale.z=r*.61
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12
    ball(0xd0a76a,2.45*Math.sin(a),.075,1.12+1.48*Math.cos(a),.066,.014,.068)
  }
  if(toys){
    const x=3.33,z=-1.87
    shadow(x,z,1.55)
    drum(wood,x,.52,z,.23,1)
    for(let i=0;i<4;i++){
      tip(i%2?0x1f9270:pine,x,1.61+i*.72,z,1.64-i*.29,2.06)
      tip(cream,x,2.18+i*.72,z,.743-i*.131,.93)
    }
    for(const [day,slot] of toys){
      const row=Math.floor(Math.sqrt(slot-1)),start=row*row+1,count=Math.min(2*row+1,32-start)
      const a=((slot-start+.5)/count-.5)*2.71
      const r=.447+row*.194
      ball(-palette[day%5],x+r*Math.sin(a),4.13-row*.612,z+r*Math.cos(a),.139)
    }
    for(let i=0;i<5;i++){
      const a=i*2*Math.PI/5
      tip(-gold,x+.185*Math.sin(a),4.89+.185*Math.cos(a),z,.154,.426).rotation.z=-a
    }
    for(let i=0;i<3;i++){
      const px=2.69+i*.77,pz=-.525-i%2*.2
      box(palette[i],px,.36,pz,.72,.68,.67)
      box(cream,px,.36,pz,.124,.7,.69);box(cream,px,.36,pz,.74,.7,.104)
      for(const s of [-1,1])ball(red,px+s*.112,.768,pz,.147,.072,.089).rotation.z=s*.44
    }
  }else{
    box(honey,3.51,3.38,-3.27,3.49,2.67,.21)
    box(0x68afbf,3.51,3.38,-3.14,3.18,2.39,.12)
    ball(-gold,4.37,3.98,-3.04,.27,.27,.035)
    for(let i=0;i<3;i++)tip(i%2?pine:teal,2.73+i*.79,2.88,-3.02,.775,1.36+i%2*.79).scale.z=.05
  }
  const lamp:T.Mesh[]=[]
  const furniture=new Map<number,T.Group>()
  const hands:T.Group[]=[]
  for(const [key,[u,v]] of Object.entries(house.items)){
    const id=Number(key),wall=[4,5,8].includes(id)
    const x=(u-50)*.115,z=wall?-1.94:Math.max(-2.44,(v-55)*.093)
    const g=group(x,wall?Math.max(.94,5.74-v*.062):.085,z)
    if(toys && id===5 && x>2.42 && x<4.64)g.position.x=4.75
    const f=tools(g)
    furniture.set(id,g)
    if(!wall)shadow(x,z,id===1?1.04:.56)
    if(id===1){
      g.rotation.y=-x*.113
      f.box(red,0,.49,0,1.73,.69,1.38)
      f.box(0xab2742,0,1.15,-.54,1.76,1.51,.44)
      f.ball(red,0,1.78,-.54,.88,.36,.23)
      f.ball(0xeb7252,0,.86,.06,.82,.22,.69)
      for(const s of [-1,1])f.ball(red,s*.785,1,0,.239,.36,.81)
    }else if(id===2){
      f.drum(0xe87342,0,.31,0,.4,.6)
      for(let i=0;i<7;i++){
        const a=i*Math.PI*2/7
        f.ball(i%2?pine:0x6ab74a,.27*Math.cos(a),.99,.21*Math.sin(a),.165,.59,.131).rotation.z=-.74*Math.cos(a)
      }
    }else if(id===3){
      f.drum(wood,0,1.4,0,.069,2.8);f.drum(honey,0,.091,0,.43,.15)
      lamp.push(f.drum(-0xffd184,0,2.71,0,.51,.74),f.ball(-cream,0,2.31,0,.179))
    }else if(id===4){
      f.box(honey,0,0,0,2.2,.15,.57)
      for(let i=0;i<8;i++){
        const h=.34+(i*7%5)*.084
        f.box(palette[i%5],i*.221-.78,h/2+.083,0,.196,h,.361)
      }
    }else if(id===5){
      f.ball(wood,0,0,0,.651,.651,.14);f.ball(cream,0,0,.1,.56,.56,.079)
      for(let i=0;i<12;i++){
        const a=i*Math.PI/6
        f.box(wood,.48*Math.sin(a),.48*Math.cos(a),.161,.031,.087,.033).rotation.z=-a
      }
      for(const h of [.26,.438]){
        const pivot=new T.Group()
        g.add(pivot);hands.push(pivot)
        const hand=f.box(ink,0,h/2,0,.051,h,.04);pivot.add(hand);pivot.position.z=.2
      }
    }else if(id===6)f.ball(0xfaa04f,0,.21,0,.681,.247,.48)
    else if(id===7){
      f.ball(honey,0,.408,0,.396,.44,.33);f.ball(honey,0,.906,0,.444,.413,.363)
      for(const s of [-1,1]){
        f.ball(wood,s*.33,1.202,0,.161);f.ball(ink,s*.143,.948,.352,.043)
        f.ball(honey,s*.32,.174,.243,.166)
      }
      f.ball(cream,0,.81,.338,.179,.13,.083);f.ball(ink,0,.86,.421,.052)
    }else if(id===8){
      f.box(wood,0,-.42,0,1.12,.114,.64)
      f.drum(gold,0,-.138,0,.101,.455);f.ball(gold,0,.245,0,.343,.337,.343)
      for(const s of [-1,1])f.ball(honey,s*.332,.28,0,.146,.204,.082)
    }
  }
  const confetti:T.Mesh[]=[]
  if(birthday){
    for(let i=0;i<3;i++){
      const x=-4.61+i*.51,y=3.06+(i%2)*.61
      ball(palette[i],x,y,-.55,.335,.47,.33)
      box(cream,x,y-1.09,-.55,.024,1.34,.024)
    }
    for(let i=0;i<35;i++)confetti.push(box(-palette[i%5],(i*13%35)*.28-4.9,0,1.63,.085,.12,.02))
    drum(cream,0,.385,2.86,.567,.62);drum(red,0,.68,2.86,.578,.119)
    for(const x of [-.26,0,.26]){
      drum(teal,x,.888,2.86,.049,.339);ball(-gold,x,1.122,2.86,.066,.123,.066)
    }
  }
  const clock=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  let minute=-1
  function animate(t:number){
    const now=Math.floor(Date.now()/60000)
    if(minute!==now && hands.length){
      minute=now
      const [h,m]=clock.format(new Date()).split(':').map(Number)
      hands[0].rotation.z=-(h+m/60)*Math.PI/6;hands[1].rotation.z=-m*Math.PI/30
    }
    confetti.forEach((f,i)=>{
      f.position.y=5.44-((t*1.35+i*.41)%5.38)
      f.rotation.set(t*3+i,t+i,t*2+i)
    })
    fire.intensity=10+Math.sin(t*7)
    flames.forEach((f,i)=>{f.scale.y=.39+.18*Math.cos(t*6+i)+.17*Math.sin(i/2);f.rotation.z=.21*Math.sin(t*4+i)})
    bulbs.forEach((b,i)=>b.scale.setScalar(.091+.023*Math.sin(t*3+i)))
    flakes.forEach((f,i)=>{f.position.y=4.681-((i*.413+t*.534)%2.68)})
  }
  const toy=group(0,0,0)
  const stripe=tools(toy)
  stripe.ball(0xf04363,0,0,0,.236)
  stripe.drum(-0xffdf77,0,0,0,.239,.088)
  stripe.ball(-0xffffff,-.085,.109,.185,.045)
  toy.visible=false
  const drops=Array.from({length:5},()=>ball(-0x89eaff,0,0,0,.044,.086,.044))
  const glow=new T.PointLight(0xffd26a,0,3.8)
  scene.add(glow)
  function interact(id:number,u:number){
    const target=furniture.get(id)
    const pulse=Math.sin(Math.PI*u)
    for(const [key,g] of furniture){
      g.rotation.z=id===key && [7,8].includes(key)?.24*Math.sin(4*Math.PI*u):0
      g.scale.y=id===key&&key===2?1+.16*pulse:1
    }
    drops.forEach((m,i)=>{
      m.visible=!!target&&id===2
      if(target)m.position.set(target.position.x+(i-2)*.14,2.24-1.42*((u*2+i*.2)%1),target.position.z+.2)
    })
    glow.intensity=target?pulse*5:0
    if(target)glow.position.copy(target.position).add(new T.Vector3(0,id===3?2.36:.52,.57))
    if(id===0)fire.intensity+=pulse*10
  }
  const dim=new T.MeshStandardMaterial({color:0x876f82})
  const lit=lamp.map(l=>l.material)
  const day=sun.intensity
  function bedtime(amount:number){
    sun.intensity=day*(1-.82*amount)
    lamp.forEach((l,i)=>l.material=amount>.45?dim:lit[i])
  }
  return {bedtime,animate,shadow,toy,furniture,interact,dispose(){
    for(const g of [cube,sphere,cylinder,cone])g.dispose()
    dim.dispose()
    mats.forEach(m=>m.dispose());shadowMat.dispose()
  }}
}
