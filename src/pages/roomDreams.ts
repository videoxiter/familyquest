import * as T from 'three'
import { nature } from '../lib/petFeelings'
import type { createPet,Species } from '../components/petModel'

function label(text:string,color:string,width:number){
  const c=document.createElement('canvas')
  c.width=384;c.height=104
  const ctx=c.getContext('2d')!
  ctx.fillStyle=color
  ctx.beginPath();ctx.roundRect(2,2,380,100,47);ctx.fill()
  ctx.font='bold 39px system-ui';ctx.textAlign='center';ctx.textBaseline='middle'
  ctx.fillStyle='#192740';ctx.fillText(text,192,50,340)
  const texture=new T.CanvasTexture(c)
  texture.colorSpace=T.SRGBColorSpace
  const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,depthTest:false,depthWrite:false}))
  sprite.scale.set(width,width*104/384,1)
  sprite.renderOrder=10
  return sprite
}

export function dreams(scene:T.Scene,actors:ReturnType<typeof createPet>[],kinds:Species[],names:string[]){
  const group=new T.Group()
  scene.add(group)
  const sphere=new T.SphereGeometry(1,16,10)
  const cube=new T.BoxGeometry()
  const colors=['#ffd359','#ff7395','#5cedd9','#fff1d2'].map(color=>new T.MeshBasicMaterial({color}))
  const confetti=Array.from({length:42},(_,i)=>{
    const bit=new T.Mesh(cube,colors[i%4])
    bit.scale.set(.09,.18,.025);group.add(bit)
    return bit
  })
  const gift=new T.Group()
  group.add(gift)
  const wrap=new T.MeshStandardMaterial({color:'#cd3258'})
  for(const [w,h,d,y,mat] of [[1.95,1.66,1.47,.84,wrap],[2.07,.26,1.57,1.74,wrap],[.32,1.86,1.6,.94,colors[0]],[2.09,.09,1.59,1.61,colors[0]]] as const){
    const part=new T.Mesh(cube,mat)
    part.scale.set(w,h,d);part.position.y=y;gift.add(part)
  }
  for(const side of [-1,1]){
    const bow=new T.Mesh(sphere,colors[0])
    bow.position.set(.28*side,2,0);bow.scale.set(.36,.16,.22);bow.rotation.z=side*.45;gift.add(bow)
  }
  function hide(i:number,u:number){
    gift.visible=u>0&&u<1
    if(!gift.visible)return
    const p=actors[i].root.position
    gift.position.set(p.x,.085,p.z+.59)
    gift.scale.setScalar(Math.min(1,u*7,(1-u)*7)*(i===0?1:.85))
  }
  const beds=actors.map((pet,i)=>{
    const color=nature[kinds[i]][4]
    pet.dress(color)
    const bed=new T.Group()
    group.add(bed)
    function cushion(tint:string,y:number,z:number,w:number,h:number,d:number){
      const o=new T.Mesh(sphere,new T.MeshStandardMaterial({color:tint}))
      o.scale.set(w,h,d);o.position.set(0,y,z);bed.add(o)
    }
    cushion(color,.15,0,1.04,.22,.85)
    cushion('#fff3cf',.29,0,.91,.16,.74)
    cushion(color,.36,.53,.9,.29,.39)
    cushion('#fff3cf',.53,.39,.87,.13,.24)
    cushion(color,.49,-.49,.86,.27,.39)
    const plate=label(names[i],'#fff4d8',1.72)
    plate.position.set(0,.17,.89);bed.add(plate)
    return bed
  })
  let bubble:ReturnType<typeof label>|undefined,who=0
  function remove(){
    if(!bubble)return
    group.remove(bubble);bubble.material.map?.dispose();bubble.material.dispose()
    bubble=undefined
  }
  function think(index:number,text:string){
    remove()
    who=index
    bubble=label(text,'#fff9ec',3.65)
    group.add(bubble)
  }
  function frame(t:number,rest:number,party:boolean){
    confetti.forEach((bit,i)=>{
      bit.visible=party
      if(party){
        bit.position.set(Math.sin(39*i)*4.6,6-((t*2+i*.47)%6),Math.cos(i)*2+1)
        bit.rotation.set(i+t*2,i+t*4,t*3+i)
      }
    })
    beds.forEach((bed,i)=>{
      bed.visible=rest>0
      actors[i].pajamas.visible=rest>.36
      if(rest>0){
        const {x,z}=actors[i].root.position
        bed.position.set(x,.074,z);bed.scale.setScalar(rest*(i===0?1:.84))
      }
    })
    if(bubble){
      const p=actors[who].root.position
      bubble.position.set(p.x,Math.min(5.1,p.y+(who===0?3.53:2.99))+.06*Math.sin(t*3),p.z)
    }
  }
  return {think,frame,hide,remove,dispose(){
    remove()
    group.traverse(o=>{
      if(o instanceof T.Sprite)o.material.map?.dispose()
      if(o instanceof T.Mesh||o instanceof T.Sprite)o.material.dispose()
    })
    sphere.dispose();cube.dispose();scene.remove(group)
  }}
}
