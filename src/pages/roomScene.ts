import { dreams } from './roomDreams'
import { type Moment,type Signals } from '../lib/petFeelings'
import { roomLife } from './roomLife'
import * as T from 'three'
import { createPet } from '../components/petModel'
import { interior } from './interior'
import type { Point } from './Cabin'
import type { RoomState } from './LivingRoom'

export function mountRoom(canvas:HTMLCanvasElement,state:RoomState,say:(text:string)=>void,signals:Signals,capture:(e:Moment,photo:()=>string)=>void){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'low-power'})
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio))
  const scene=new T.Scene()
  scene.background=new T.Color(0x121e35)
  const camera=new T.OrthographicCamera(-7,7,5,-5,.1,65)
  const {house,guests,zone,toys,birthday}=state
  const room=interior(scene,house,toys,birthday,zone,state.cards)
  const actors=[createPet('fox',house.fed,!!toys,{}),...guests.map(g=>createPet(g.kind,0,false,g.look))]
  const positions=[[0],[-1.03,1.12],[0,-1.66,1.66],[-.65,-2.16,.94,2.52]][actors.length-1]
  const pads=actors.map((pet,i)=>{
    const x=positions[i],z=i===0?1.38:i===3?2.45:i===1?1.96:1.04
    pet.root.scale.setScalar(i===0?.955:.721)
    pet.root.position.set(x,.104,z)
    scene.add(pet.root)
    return room.shadow(x,z,i===0?.91:.684)
  })
  const kinds=['fox' as const,...guests.map(g=>g.kind)]
  const fx=dreams(scene,actors,kinds,['Искра',...guests.map(g=>g.name)])
  let pending:Moment|undefined
  const life=roomLife(room,actors,pads,kinds,!!toys,birthday,house.phase==='night',say,fx,{
    ...signals,moment(event){pending=event;signals.moment(event)}
  },house.phase==='evening')
  let first=true
  let angle=-.116,zoom=1,t=0,last=0,frame=0,paused=false,visible=false,hit=-1,started=-5
  const media=matchMedia('(prefers-reduced-motion: reduce)')
  function draw(){
    const a=canvas.clientWidth/Math.max(1,canvas.clientHeight)
    const w=Math.max(6.94,4.54*a)/zoom
    camera.left=-w;camera.right=w;camera.top=w/a;camera.bottom=-w/a
    camera.position.set(20*Math.sin(angle),9.2,20*Math.cos(angle))
    camera.lookAt(0,2.52,0);camera.updateProjectionMatrix()
    room.animate(t)
    life.update(t,angle,hit,Math.sin(Math.PI*Math.max(0,1-(t-started)/.94)))
    renderer.render(scene,camera)
    if(visible&&!paused&&canvas.width&&canvas.height){
      const photo=()=>{
        const c=document.createElement('canvas')
        c.width=Math.min(560,canvas.width);c.height=Math.round(c.width*canvas.height/canvas.width)
        c.getContext('2d')!.drawImage(canvas,0,0,c.width,c.height)
        return c.toDataURL('image/jpeg',.78)
      }
      if(first){
        first=false
        if(guests.length)capture({key:'first',title:'Первая встреча'},photo)
        if(birthday||toys&&['12-31','01-01'].includes(house.date.slice(5)))capture({key:'holiday',title:birthday?'День рождения':'Новый год'},photo)
      }
      if(pending){capture(pending,photo);pending=undefined}
    }
  }
  function tick(now:number){
    frame=requestAnimationFrame(tick)
    if(now-last<40)return
    t+=Math.min(.08,(now-last)/1000);last=now
    draw()
  }
  function resume(){
    cancelAnimationFrame(frame)
    paused=media.matches||document.documentElement.dataset.motion==='off'
    if(paused)started=-5
    if(!visible||document.hidden)return
    draw()
    if(!paused)frame=requestAnimationFrame(tick)
  }
  const motion=new MutationObserver(resume)
  motion.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']})
  document.addEventListener('visibilitychange',resume)
  media.addEventListener('change',resume)
  const observer=new IntersectionObserver(([e])=>{visible=e.isIntersecting;resume()})
  observer.observe(canvas)
  const resize=new ResizeObserver(()=>{
    if(!canvas.clientWidth||!canvas.clientHeight)return
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false)
    draw()
  })
  resize.observe(canvas)
  const timer=setInterval(()=>{if(paused&&visible&&!document.hidden)draw()},30000)
  return {
    hold:life.hold,
    game:life.game,
    grab(x:number,y:number){
      const ray=new T.Raycaster()
      ray.setFromCamera(new T.Vector2(x,y),camera)
      return actors.findIndex(p=>ray.intersectObject(p.root,true).length>0)
    },
    carry(i:number,x:number,y:number,end=false){
      const ray=new T.Raycaster()
      ray.setFromCamera(new T.Vector2(x,y),camera)
      const point=ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),-1),new T.Vector3())
      const seat=[1,6].find(id=>room.furniture.has(id)&&ray.intersectObject(room.furniture.get(id)!,true).length)
      life.carry(i,point??actors[i].root.position,seat??-1,end)
      draw()
    },
    play(){if(!paused)life.play()},
    meet(){if(!paused)life.meet()},
    visit(id:number){if(!paused)life.visit(id)},
    move(delta:number,scale=0){
      angle=Math.max(-.59,Math.min(.59,angle+delta))
      zoom=Math.max(.87,Math.min(1.65,zoom+scale))
      draw()
    },
    reset(){angle=-.116;zoom=1;draw()},
    stroke(i:number){if(!paused){hit=i;started=t;life.stroke(i);draw()}},
    place(id:number,x:number,y:number):Point|null{
      const ray=new T.Raycaster()
      ray.setFromCamera(new T.Vector2(x,y),camera)
      const wall=[4,5,8].includes(id)
      const surface=wall?new T.Plane(new T.Vector3(0,0,1),1.94):new T.Plane(new T.Vector3(0,1,0),-.085)
      const pt=ray.ray.intersectPlane(surface,new T.Vector3())
      if(!pt||Math.abs(pt.x)>5.89||(wall?(pt.y<.3||pt.y>5.7):Math.abs(pt.z)>3.85))return null
      return [T.MathUtils.clamp(Math.round(pt.x/.115+50),10,90),
        T.MathUtils.clamp(Math.round(wall?(5.74-pt.y)/.062:pt.z/.093+55),18,85)]
    },
    pick(x:number,y:number){
      const ray=new T.Raycaster()
      ray.setFromCamera(new T.Vector2(x,y),camera)
      const actor=actors.findIndex(pet=>ray.intersectObject(pet.root,true).length>0)
      if(actor<0&&!paused){
        for(const [id,g] of room.furniture)if(ray.intersectObject(g,true).length){
          life.visit(id)
          break
        }
      }
      return actor
    },
    save(){
      draw()
      const ratio=renderer.getPixelRatio()
      try {
        renderer.setPixelRatio(Math.min(4,1600/canvas.clientWidth))
        draw()
        const a=document.createElement('a')
        a.href=canvas.toDataURL('image/png');a.download='FamilyQuest-'+house.date+'.png';a.click()
      }finally{renderer.setPixelRatio(ratio);draw()}
    },
    dispose(){
      clearInterval(timer);cancelAnimationFrame(frame)
      observer.disconnect();resize.disconnect();motion.disconnect()
      media.removeEventListener('change',resume);document.removeEventListener('visibilitychange',resume)
      fx.dispose();actors.forEach(p=>p.dispose());room.dispose();renderer.dispose();renderer.forceContextLoss()
    }
  }
}
