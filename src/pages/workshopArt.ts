import * as T from 'three'
import {builds,type Workshop} from '../lib/homeClock'

// Все этапы используют одни геометрии, переключаем видимость без пересборки дома.
export function workshopArt(scene:T.Scene){
  const root=new T.Group()
  scene.add(root)
  const cube=new T.BoxGeometry(),ball=new T.SphereGeometry(1,10,7),cone=new T.ConeGeometry(1,1,8)
  const colors=new Map<number,T.MeshStandardMaterial>()
  const oak=0xa35033,honey=0xffbd36,leaf=0x269866,red=0xe84257,cream=0xffebbd,teal=0x158383
  const rotor=new T.Group()
  const pieces:{mesh:T.Object3D;threshold:number}[]=[]
  const lamps:T.Mesh[]=[]
  for(const [i,b] of builds.entries()){
    const group=new T.Group()
    group.position.set(b.x,0,9.03)
    root.add(group)
    function add(step:number,color:number,x:number,y:number,z:number,w:number,h:number,d:number,geo:T.BufferGeometry=cube,angle=0,parent=group){
      if(!colors.has(color))colors.set(color,new T.MeshStandardMaterial({color}))
      const mesh=new T.Mesh(geo,colors.get(color))
      mesh.scale.set(w,h,d);mesh.position.set(x,y,z);mesh.rotation.z=angle
      parent.add(mesh);pieces.push({mesh,threshold:i*64+step})
      return mesh
    }
    add(0,oak,0,.13,0,2.77,.25,.7)
    for(const s of [-1,1])add(0,honey,s*1.25,.25,0,.14,.34,.77)
    if(i===0||i===2){
      for(const s of [-1,1]){
        add(16,teal,s*1.13,1.19,0,.16,2,.19)
        add(16,honey,s*1.13,2.22,0,.17,.17,.17,ball)
      }
      for(let j=-4;j<=4;j++){
        const x=j*.25,y=i===0?2.75-.55*x*x:1.75+.46*x*x
        add(32,i===0?leaf:oak,x,y,0,.37,i===0?.19:.075,.14,cube,(i===0?-1:1)*Math.atan(x))
        if(i===0){
          add(48,leaf,x,y+.09,0,.21,.23,.17,ball)
          add(64,j%2?red:cream,x,y,.17,.16,.16,.12,ball)
          add(64,honey,x,y,.29,.066,.066,.055,ball)
        }else if(j%2===0){
          add(48,oak,x,y-.14,0,.055,.32,.055)
          add(48,teal,x,y-.29,0,.34,.1,.34)
          lamps.push(add(64,[red,honey,0x88e9ff][(j+4)%3],x,y-.53,0,.174,.26,.174,ball))
        }
      }
    }else if(i===1){
      add(16,0x69312e,0,.32,0,2.4,.21,.61)
      for(let j=-2;j<=2;j++){
        const x=j*.46
        add(32,leaf,x,.63,0,.06,.6,.06)
        for(const s of [-1,1])add(48,leaf,x+s*.11,.78,0,.14,.26,.1,ball,-s*.67)
        add(64,red,x,.76,.19,.16,.19,.15,ball)
        add(64,cream,x-.05,.82,.32,.034,.04,.03,ball)
      }
    }else{
      add(16,cream,0,.91,0,1.25,1.48,.72)
      add(32,teal,0,.61,.38,.42,.76,.07)
      add(32,red,0,1.97,0,.99,.8,.82,cone)
      rotor.position.set(0,1.52,.5);group.add(rotor)
      for(let j=0;j<4;j++){
        const a=j*Math.PI/2
        add(48,oak,-Math.sin(a)*.56,Math.cos(a)*.56,0,.083,1.12,.08,cube,a,rotor)
        add(64,honey,-Math.sin(a)*.78,Math.cos(a)*.78,.06,.31,.76,.08,cube,a,rotor)
      }
      add(48,red,0,0,.16,.21,.21,.14,ball,0,rotor)
    }
  }
  const sparks=Array.from({length:6},()=>{
    const spark=new T.Mesh(ball,colors.get(honey));root.add(spark);return spark
  })
  let last=-1
  return {
    draw(work:Workshop|undefined,t:number,offset:number,zone:number,active:boolean){
      root.visible=!!work&&(zone===0||zone===13||zone===14)
      if(!root.visible||!work)return
      root.position.z=offset
      const total=work.shifts+work.bonus
      if(last!==total){for(const p of pieces)p.mesh.visible=p.threshold<=total;last=total}
      rotor.rotation.z=total>=256?-t*.86:.67
      lamps.forEach((lamp,i)=>lamp.scale.y=.25+.044*Math.sin(t*3+i))
      const build=work.working===null?undefined:builds[work.working]
      sparks.forEach((s,i)=>{
        s.visible=!!build&&active
        if(!s.visible||!build)return
        const u=(t*1.2+i/6)%1
        s.scale.setScalar(.095*Math.sin(u*Math.PI))
        s.position.set(build.x+Math.sin(i*4+u)*.88,.5+u*1.45,8.52)
      })
    },
    dispose(){
      scene.remove(root);cube.dispose();ball.dispose();cone.dispose();colors.forEach(m=>m.dispose())
    }
  }
}
