import { scarves, type Look } from '../lib/wardrobe'
import * as T from 'three'
import { pals, type Kind } from './Animal'

export type Species = Kind | 'fox'
type Point = [number, number, number]

export function createPet(kind: Species, level: number, festive: boolean, style:Look) {
  const fox = kind === 'fox', bunny = kind === 'rabbit', owl = kind === 'owl'
  const bird = owl || kind === 'penguin', cat = kind === 'cat'
  const fur = kind === 'fox' ? '#fa7926' : pals[kind][4]
  const dark = kind === 'fox' ? '#69312e' : pals[kind][5]
  const cream = '#fff2d6', ink = '#27182a', gold = '#ffc235'
  const root = new T.Group()
  const materials = new Map<string,T.Material>()
  const geometries = new Set<T.BufferGeometry>()
  const sphere = new T.SphereGeometry(1,32,22)
  function part(parent:T.Object3D, geometry:T.BufferGeometry, color:string, x:number,y:number,z:number){
    geometries.add(geometry)
    let material = materials.get(color)
    if(!material){
      material = color==='#ffffff' ? new T.MeshBasicMaterial({color}) :
        new T.MeshStandardMaterial({color,roughness:color===ink?.23:.77})
      materials.set(color,material)
    }
    const mesh = new T.Mesh(geometry,material)
    mesh.position.set(x,y,z)
    parent.add(mesh)
    return mesh
  }
  function oval(parent:T.Object3D,c:string,x:number,y:number,z:number,w:number,h:number,d:number){
    const o=part(parent,sphere,c,x,y,z)
    o.scale.set(w,h,d)
    return o
  }
  function group(parent:T.Object3D,x:number,y:number,z:number){
    const g=new T.Group()
    parent.add(g)
    g.position.set(x,y,z)
    return g
  }
  function line(parent:T.Object3D,c:string,r:number,...points:Point[]){
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    return part(parent,new T.TubeGeometry(path,24,r,8,false),c,0,0,0)
  }
  const body=group(root,0,0,0), head=group(body,0,1.56,.06)
  const tail=group(body,0,.32,-.29)
  const eyes:T.Group[]=[], ears:T.Group[]=[]
  oval(body,fur,0,.69,0,.6,.72,.52)
  oval(body,cream,0,.68,.26,.45,.58,.32)
  oval(head,fur,0,0,0,.89,.73,.705)
  if(fox || kind==='squirrel'){
    // A continuous tapered brush, curved back towards the shoulder.
    const path=new T.CatmullRomCurve3([new T.Vector3(),new T.Vector3(.65,.04,-.25),
      new T.Vector3(1,.48,-.31),new T.Vector3(1.05,1,-.28),new T.Vector3(.85,1.36,-.23)])
    const brush=new T.TubeGeometry(path,40,1,24,false)
    const pos=brush.attributes.position, v=new T.Vector3()
    for(let i=0;i<pos.count;i++){
      const t=Math.floor(i/25)/40, center=path.getPointAt(t)
      v.fromBufferAttribute(pos,i).sub(center).multiplyScalar((fox?.32:.4)*Math.sin(Math.PI*t)**.65).add(center)
      pos.setXYZ(i,v.x,v.y,v.z)
    }
    brush.computeVertexNormals()
    const base=part(tail,brush,fur,0,0,0)
    if(fox){
      const tip=brush.clone()
      brush.setDrawRange(0,27*24*6)
      tip.setDrawRange(27*24*6,13*24*6)
      part(tail,tip,cream,0,0,0)
    }else base.scale.y=1.13
  }else if(cat){
    line(tail,dark,.105,[0,0,0],[.75,0,-.08],[1,.34,-.1],[.93,.72,-.16])
    oval(tail,cream,.93,.72,-.16,.11,.14,.11)
  }else if(bunny) oval(tail,cream,0,.1,-.32,.27,.25,.25)
  const limbs:{side:number;foot:T.Mesh;arm:T.Group}[]=[]
  for(const s of [-1,1]){
    const foot=oval(body,bird?gold:cream,s*.32,.142,.27,.235,.145,.3)
    const arm=group(body,s*.56,.94,.18)
    oval(arm,bird?dark:fur,-s*.08,-.25,.04,.161,.36,.19).rotation.z=s*.32
    if(!bird) oval(arm,fox?dark:cream,-s*.155,-.5,.176,.151,.16,.15)
    limbs.push({side:s,foot,arm})
    const ear=group(head,s*.52,.39,0)
    ears.push(ear)
    if(bunny){
      oval(ear,fur,0,.39,0,.21,.64,.154)
      oval(ear,'#ff9da7',0,.43,.075,.137,.49,.096)
    }else if(!bird){
      const shape=new T.SphereGeometry(1,32,24)
      const p=shape.attributes.position
      for(let i=0;i<p.count;i++){
        const w=1-.74*p.getY(i)
        p.setXYZ(i,p.getX(i)*w,p.getY(i),p.getZ(i)*w)
      }
      shape.computeVertexNormals()
      part(ear,shape,fur,0,.19,0).scale.set(.277,.49,.222)
      part(ear,shape,fox?'#802e35':'#ff9b98',0,.23,.09).scale.set(.186,.344,.158)
    }else if(owl) oval(ear,dark,0,.075,0,.16,.32,.187)
    if(bird) oval(head,cream,s*.307,.008,.485,.415,.456,.2)
    else {
      oval(head,cream,s*.305,-.278,.405,.48,.294,.265).rotation.z=s*.22
      oval(head,cream,s*.099,-.187,.665,.16,.113,.113)
    }
    const eye=group(head,s*.344,.04,bird?.67:.635)
    eyes.push(eye)
    oval(eye,ink,0,0,0,bird?.161:.101,bird?.185:.139,.072)
    oval(eye,'#ffffff',-.025,.05,.067,.034,.034,.016)
    oval(eye,'#ffffff',.035,-.035,.069,.014,.014,.009)
    oval(head,'#ff9991',s*.52,-.126,bird?.65:.596,.09,.045,.03)
    if(!bird) line(head,ink,.012,[0,-.228,.757],[s*.066,-.268,.748],[s*.126,-.244,.766])
    if(cat)for(const y of [-.24,-.31])line(head,dark,.009,[s*.48,y,.68],[s*.73,y,.66],[s*.97,y*1.1,.59])
  }
  if(cat)for(const s of [-1,0,1]) oval(head,dark,s*.15,.49,.48,.05,.167,.04).rotation.x=-.73
  if(bird){
    const bill=part(head,new T.ConeGeometry(.135,.218,16),gold,0,-.158,.772)
    bill.rotation.x=owl?2.54:1.88
    oval(head,gold,0,-.105,.733,.129,.072,.089)
    if(!owl) oval(head,cream,0,-.324,.517,.362,.246,.13)
  }else oval(head,bunny?'#dc7084':ink,0,-.147,.752,.091,.068,.081)
  if(kind==='squirrel'){
    for(const s of [-1,1]){
      oval(head,'#ffffff',s*.037,-.302,.722,.036,.061,.024)
      oval(ears[s===1?1:0],dark,0,.693,0,.048,.155,.052)
    }
  }

  if(!fox && style.eyes && style.eyes!=='none'){
    const z=bird?.79:.738
    for(const s of [-1,1]){
      part(head,new T.TorusGeometry(.242,.025,10,40),ink,s*.344,.04,z)
      if(style.eyes==='sun'){
        oval(head,'#223253',s*.344,.04,z,.246,.246,.03)
        oval(head,'#b4e8ff',s*.344-.09,.142,z+.03,.032,.069,.009).rotation.z=-.66
      }
      line(head,ink,.023,[s*.58,.04,z],[s*.78,.04,.48],[s*.875,.04,0])
    }
    line(head,ink,.023,[-.11,.04,z],[0,.079,z+.02],[.11,.04,z])
  }
  if(!fox && style.hat==='beret'){
    oval(head,'#d93659',0,.667,0,.544,.17,.469).rotation.z=.15
    oval(head,'#ac2550',-.021,.848,0,.058,.058,.058)
  }
  if(!fox && style.hat==='wizard'){
    oval(head,'#55279d',0,.635,0,.65,.074,.537)
    part(head,new T.ConeGeometry(.431,.706,32),'#8244da',0,.991,0)
    oval(head,gold,0,.907,.285,.087,.089,.034)
    oval(head,gold,0,1.346,0,.067,.067,.067)
  }
  if(!fox && style.hat==='winter'){
    oval(head,'#eb2747',0,.711,0,.51,.36,.48)
    oval(head,cream,0,.631,0,.595,.115,.56)
    oval(head,'#eb2747',.344,.903,0,.361,.131,.163).rotation.z=-.41
    oval(head,cream,.674,.752,.083,.167,.167,.167)
  }
  if(!fox && style.back==='wings'){
    for(const s of [-1,1]){
      oval(body,'#c6a9ff',s*.825,.905,-.379,.268,.665,.144).rotation.z=-s*.69
      oval(body,'#a5f8ee',s*.871,.568,-.368,.193,.431,.129).rotation.z=-s*1.03
    }
  }
  if(!fox && style.back==='bag'){
    oval(body,'#b15528',0,.768,-.542,.688,.476,.276)
    for(const s of [-1,1])oval(body,'#ed9844',s*.566,.679,-.407,.157,.257,.206)
    oval(body,'#e28d42',0,.936,-.675,.534,.223,.171)
    oval(body,gold,0,.827,-.841,.068,.071,.023)
  }
  if(!fox && style.coat==='sweater'){
    oval(body,'#bf2346',0,.69,0,.621,.751,.61)
    oval(body,cream,0,.545,0,.624,.057,.612)
  }
  if(fox?festive || level>=5:style.scarf && style.scarf!=='none'){
    const wool=fox?(festive?'#ce2441':'#009a95'):scarves[style.scarf!]
    oval(body,wool,0,.991,.04,.635,.151,.56)
    oval(body,wool,-.28,.741,.525,.122,.31,.063).rotation.z=-.33
    oval(body,cream,-.348,.54,.53,.127,.034,.066).rotation.z=-.33
  }
  if(!fox && style.badge==='bow'){
    for(const s of [-1,1])oval(body,'#ee3674',s*.125,.815,.627,.129,.117,.069)
    oval(body,'#ffb3cc',0,.815,.681,.071,.071,.049)
  }
  if(!fox && style.badge==='star'){
    const star=new T.Shape()
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5,r=i%2?.064:.14
      if(i)star.lineTo(Math.sin(a)*r,Math.cos(a)*r)
      else star.moveTo(0,r)
    }
    star.closePath()
    part(body,new T.ExtrudeGeometry(star,{depth:.025,bevelThickness:.012,bevelSize:.012}),gold,0,.84,.59)
  }
  if(!fox && style.coat==='cape'){
    const cape=part(body,new T.CylinderGeometry(.49,.83,.94,40,1,true,Math.PI*.42,Math.PI*1.16),'#7248b9',0,.58,0)
    cape.material.side=T.DoubleSide
    const trim=part(body,new T.CylinderGeometry(.825,.843,.045,40,1,true,Math.PI*.42,Math.PI*1.16),gold,0,.108,0)
    trim.material.side=T.DoubleSide
  }
  if(fox && level>=15){
    oval(body,'#9b4c29',0,.825,-.497,.49,.48,.26)
    oval(body,'#e28d42',0,.985,-.622,.46,.223,.17)
    oval(body,gold,0,.86,-.793,.063,.065,.023)
    if(level>=25){
      oval(body,'#ffda67',-.615,.57,.45,.136,.185,.126)
      for(const y of [.395,.738])oval(body,dark,-.615,y,.45,.158,.048,.147)
    }
  }
  if(fox?level>=40:style.hat==='crown'){
    part(head,new T.CylinderGeometry(.267,.225,.139,24),gold,0,.741,0)
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3
      part(head,new T.ConeGeometry(.115,.19,8),gold,.207*Math.sin(a),.89,.207*Math.cos(a))
      oval(head,'#ff5262',.207*Math.sin(a),.99,.207*Math.cos(a),.035,.035,.035)
    }
  }
  const pajamas=group(body,0,0,0)
  pajamas.visible=false
  function dress(color:string){
    oval(pajamas,color,0,.68,.03,.644,.698,.635)
    for(const y of [.42,.65,.88])oval(pajamas,cream,0,y,.68,.054,.054,.035)
    oval(pajamas,cream,0,1.02,.04,.68,.092,.606)
    for(const s of [-1,1])oval(pajamas,color,s*.555,.81,.21,.185,.21,.235)
  }
  function pose(t:number,turn:number,lookX:number,lookY:number,joy:number,sleep:boolean,phase:number,step=0,walk=0,wavePaw=0){
    root.rotation.y=turn
    body.scale.y=(sleep?.88:1)+.012*Math.sin(2.5*t)
    body.position.y=joy*.158
    head.rotation.set(sleep?.26:lookY*.21-.135*joy,lookX*.4,.043*Math.sin(t*1.8)+joy*.18)
    tail.rotation.y=.27*Math.sin(t*2.35)+joy*.41
    tail.rotation.z=.068*Math.sin(t*3.1)+joy*.15
    ears.forEach((g,i)=>g.rotation.z=(i?1:-1)*(-.41+.055*Math.sin(t*3+i)-joy*.22))
    const wave=Math.sin(phase*Math.PI)
    body.position.x=0
    body.rotation.z=0
    if(bunny)body.position.y+=.19*Math.abs(Math.sin(phase*2*Math.PI))
    if(owl)head.rotation.x+=.68*wave
    if(kind==='squirrel')tail.rotation.y+=wave*Math.sin(phase*6*Math.PI)*.89
    if(cat){body.scale.y+=wave*.105;head.rotation.x-=wave*.32}
    if(kind==='penguin'){
      body.position.x=.43*Math.sin(phase*Math.PI*2)
      body.rotation.z=-body.position.x*.37
    }
    for(const {side,foot,arm} of limbs){
      const stride=Math.sin(step)*side*walk
      foot.position.z=.27+.189*stride
      foot.position.y=.142+Math.max(0,side*Math.cos(step))*.123*walk
      arm.scale.setScalar(1)
      arm.rotation.y=0
      arm.rotation.x=stride*.52-wavePaw*1.12
      arm.rotation.z=side*(owl?(.95+.73*Math.sin(step))*walk:.16*walk)+side*.32*wavePaw
    }
    const blink=Math.max(.065,Math.min(1,Math.abs((t+1.6)%4.4-2.2)*9))
    eyes.forEach(g=>g.scale.y=sleep||joy>.56?.076:blink)
  }
  function clap(t:number){
    for(const {arm,side} of limbs)arm.rotation.z=-side*(.35+.42*Math.sin(t*16))
  }
  function embrace(){
    for(const {arm,side} of limbs){arm.rotation.x=-1.52;arm.rotation.z=side*.16}
  }
  // Направляем лапу от плеча к рукоятке в мировых координатах.
  const localTip=new T.Vector3(),direction=new T.Vector3()
  function reach(target:T.Vector3){
    for(const {arm,side} of limbs){
      direction.copy(target)
      body.worldToLocal(direction).sub(arm.position)
      localTip.set(-side*.155,-.5,.176)
      const length=direction.length()
      if(length<.01)continue
      arm.scale.setScalar(T.MathUtils.clamp(length/localTip.length(),.85,1.42))
      arm.quaternion.setFromUnitVectors(localTip.normalize(),direction.normalize())
    }
  }
  return {root,pose,reach,clap,embrace,pajamas,dress,dispose(){
    geometries.forEach(g=>g.dispose())
    materials.forEach(m=>m.dispose())
  }}
}
