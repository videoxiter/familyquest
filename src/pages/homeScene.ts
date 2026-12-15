import * as T from 'three'
import { createPet } from '../components/petModel'
import { nature } from '../lib/petFeelings'
import {workScene} from './homeWorkScene'
import {completed,newScenes,changes,workNames,type Effect,type ProgressSnapshot} from '../lib/homeWorld'
import { itinerary,rooms,spot,type Call,type Point3 } from '../lib/homeWorld'
import type { RoomState } from './LivingRoom'
import { buildHouse } from './homeArt'
import type { Decor } from './BigHome'

const views=[
  [0,5.29,2.4,25,20],[-6.45,2.1,0,9.8,6.6],[6.45,2.1,0,9.8,6.6],
  [-6.45,7.19,0,9.8,6.6],[6.45,7.19,0,9.8,6.6],
  [-4.85,1.08,6.86,14.4,8],[6.53,1.13,6.9,10.96,8],[8.35,1.75,4.52,6.1,5.32]
]
const routines=[
  [1,2,5,4,6,3],[5,4,2,3,6,1],[4,3,1,6,2,5],[6,1,3,2,4,5]
]
const labels=['','У камина','На кухне','Сон','Танцы','На прогулке','На грядке','Среди цветов']
export function mountHome(canvas:HTMLCanvasElement,state:RoomState,initial:Decor,report:(s:string[])=>void,select:(zone:number)=>void,caption:(text:string)=>void){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'low-power'})
  renderer.setPixelRatio(Math.min(1.7,devicePixelRatio))
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-12,12,9,-9,.1,110)
  const night=state.house.phase==='night',evening=state.house.phase==='evening'
  const sun=new T.DirectionalLight(evening?0xffbe83:0xfff0d7,night?1:1.75)
  sun.position.set(-5,12,8)
  scene.add(sun,new T.HemisphereLight(night?0xc0cbff:0xfffaff,0xffd0da,night?1.49:1.81))
  const hearth=new T.PointLight(0xff933f,12,6)
  hearth.position.set(-6.07,1.47,-.02);scene.add(hearth)
  const floor=new T.CircleGeometry(.65,22)
  const shade=new T.MeshBasicMaterial({transparent:true,opacity:.22,color:0x372949,depthWrite:false})
  const cast=[{kind:'fox' as const,name:'Искра',look:{}},...state.guests]
  const actors=cast.map(({kind},i)=>{
    const pet=createPet(kind,i?0:state.house.fed,!i&&!!state.toys,cast[i].look)
    pet.dress(nature[kind][4])
    pet.root.scale.setScalar(i?.645:.705)
    const shadow=new T.Mesh(floor,shade);shadow.rotation.x=-Math.PI/2
    const zone=night?3:[1,2,4,3][i]
    const p=new T.Vector3(...spot(zone,i))
    scene.add(pet.root,shadow)
    return {pet,p,kind,zone,shadow,steps:[] as Point3[],action:labels[zone],
      wait:2.4+i*1.41,turn:1,yaw:0,stride:0,planned:null as Call|null}
  })
  let info=initial,art=decorate(initial)
  function decorate(next:Decor){
    scene.background=new T.Color(night?0x152340:evening?0xaa7190:next.weather&&next.season!==3?0x7ca3c1:0x84cdec)
    return buildHouse(scene,next.home,next.season,next.beds,night,Object.keys(state.house.items).map(Number))
  }
  let frame=0,visible=false,stop=false,last=0,t=0,angle=-.085,zone=0,zoom=1
  let tilt=20
  let cameraView=views[0].slice(),message=''
  const media=matchMedia('(prefers-reduced-motion: reduce)')
  const quiet=()=>media.matches||document.documentElement.dataset.motion==='off'
  let film:ReturnType<typeof workScene>|undefined,elapsed=0
  let queue:Effect[]=[]
  function finish(){
    film?.dispose();film=undefined;caption('')
    cameraView=views[zone].slice();tilt=zone===0?20:zone<=4?9:zone===7?19:31
  }
  function cancel(){
    queue=[]
    if(film)finish()
  }
  function play(key:Effect,i:number){
    const count=completed(info.home,key)
    if(!count||quiet()||stop||!actors[i])return
    film=workScene(scene,key,i,count);elapsed=0
    caption(cast[i].name+' · '+workNames[key])
  }
  function enqueue(before:ProgressSnapshot){
    if(quiet()||stop)return
    for(const k of newScenes(before,info.home)){
      if((!zone||changes[k][0]===zone)&&!queue.includes(k))queue.push(k)
    }
  }
  function go(i:number,call:Call){
    const a=actors[i]
    if(a.steps.length&&!quiet()&&!stop){
      if(a.zone===call.zone&&a.zone<=4){a.action=call.activity;a.planned=null;a.wait=call.activity==='Сон'?14:20}
      else a.planned=call
      return
    }
    a.planned=null
    a.action=call.activity
    a.steps=itinerary(a.zone,call.zone,i,a.action)
    a.zone=call.zone
    a.wait=call.activity==='Сон'?14:call.activity==='Сказка'?20:call.activity==='Ужин'?15:7
    if(quiet()||stop){
      a.p.set(...a.steps.at(-1)!);a.steps=[]
    }
  }
  function next(i:number){
    const a=actors[i]
    if(a.planned){const call=a.planned;a.planned=null;go(i,call);return}
    if(night&&a.zone===3&&a.action==='Сон'){a.wait=60;return}
    const n=a.turn++
    const dest=night?3:info.home.greenhouse&&n%9===8?7:routines[i][n%6]
    const games=['Качели','Горка','Батут','Песочница',...(info.season===0?['Санки','Коньки','Снежки']:[])]
    const action=dest===5?games[(i+Math.floor(n/6))%games.length]:labels[dest]
    go(i,{zone:dest,activity:action})
  }
  function draw(dt=0){
    if(quiet())cancel()
    if(film&&(elapsed+=dt)>=7)finish()
    if(!film&&queue.length&&!stop)play(queue.shift()!,0)
    const ratio=canvas.clientWidth/Math.max(1,canvas.clientHeight)
    const speed=quiet()?1:1-Math.exp(-dt*6.4)
    cameraView=film?.view??cameraView.map((v,i)=>v+(views[zone][i]-v)*speed)
    const [x,y,z,w,h]=cameraView,half=Math.max(w/2,h*ratio/2)/(film?1:zoom)
    camera.left=-half;camera.right=half;camera.top=half/ratio;camera.bottom=-half/ratio
    const pitch=zone===0?20:zone<=4?9:zone===7?19:31
    if(film)tilt=10
    else tilt+=(pitch-tilt)*(stop?1:speed)
    camera.position.set(x+38*Math.sin(film?0:angle),y+tilt,z+38*Math.cos(film?0:angle))
    camera.lookAt(x,y,z);camera.updateProjectionMatrix()
    hearth.intensity=11+Math.sin(t*5)
    const notes:string[]=[]
    let effect=''
    actors.forEach((a,i)=>{
      const {pet,p,kind,steps}=a
      if(film){
        pet.root.visible=film.index===i;a.shadow.visible=false
        if(pet.root.visible){
          pet.pajamas.visible=false
          const thanks=film.animate(elapsed,pet)
          if(thanks&&elapsed-dt<=5.01)caption(cast[i].name+' · '+thanks)
          notes.push(thanks??workNames[film.key])
        }else notes.push(a.action)
        return
      }
      if(!steps.length&&dt>0&&(a.planned||(a.wait-=dt)<=0))next(i)
      const moving=steps.length>0
      let yaw=0,jump=0,paw=0,joy=0
      if(moving){
        const [tx,ty,tz]=steps[0]
        const d=Math.hypot(tx-p.x,ty-p.y,tz-p.z)
        const onStairs=ty>0&&ty<5
        const occupied=onStairs&&actors.some((other,j)=>j!==i&&other.steps.length&&
          other.p.y>0&&other.p.y<5&&Math.abs(other.p.z-tz)<.5&&
          (other.p.x-p.x)*Math.sign(tx-p.x)>0&&Math.abs(other.p.x-p.x)<.75)
        const step=occupied?0:Math.min(d,dt*nature[kind][2]*2.05)
        if(d>.001)yaw=Math.atan2(tx-p.x,tz-p.z)
        p.x+=(tx-p.x)*step/(d||1);p.y+=(ty-p.y)*step/(d||1);p.z+=(tz-p.z)*step/(d||1)
        if(step>=d-.001)steps.shift()
        a.stride+=step*6.5
        jump=Math.abs(Math.sin(a.stride))*(kind==='rabbit'?.24:.08)+(kind==='owl'?.43:0)
      }
      pet.root.visible=a.shadow.visible=zone===0||zone>=5||p.z<3
      pet.root.position.copy(p)
      const asleep=!moving&&a.zone===3
      pet.pajamas.visible=asleep
      const action=a.action
      if(!moving){
        if(action==='Наклон')paw=.32
        if(asleep)jump=.84
        if(action==='Танцы'||action==='Победа'){
          yaw=t*3+i;paw=.92;joy=.5;jump=.45*Math.abs(Math.sin(t*4))
        }
        if(action==='Батут')jump=.74+1.6*Math.abs(Math.sin(t*3))
        if(action==='Качели'){pet.root.position.copy(art.swing.position);jump=.085}
        if(action==='Горка'){
          const phase=(t%4)/4
          const u=phase<.68?(phase/.68)**2:(1-phase)/.32
          pet.root.position.z=4.52+u*2.64;jump=2.46-u*2.21
          if(phase>.68){pet.root.position.x-=1.12*Math.sin(Math.PI*u);yaw=Math.PI}
        }
        if(action==='Санки'){effect=action;jump=.45;pet.root.position.z+=.45*Math.sin(t*3)}
        if(action==='Песочница'){jump=.3;paw=Math.abs(Math.sin(t*4))}
        if(action==='Коньки'){
          pet.root.position.x=-1.64+1.53*Math.sin(t+i*1.57)
          pet.root.position.z=4.84+Math.cos(t+i*1.57)
          yaw=Math.cos(t+i*1.57)*1.44
        }
        if(action==='Ужин'||action==='Снежки'||action==='Музыка'||action==='Садовник'||action==='У плиты')paw=.55+.5*Math.sin(t*5+i)
        if(action==='Снежки'||action==='Сказка'||action==='Ужин'||action==='У плиты'||(!effect&&action==='Сон'))effect=action
        if(action==='Ужин'||action==='У плиты'){yaw=i<2?1.1:-1.1;joy=.5+.4*Math.sin(t*4+i)}
        if(action==='Полоса'){
          pet.root.position.x=6.5+3*Math.sin(t*1.47);jump=Math.abs(Math.sin(t*4))*.85
        }
      }
      pet.root.position.y+=jump
      a.shadow.position.copy(p);a.shadow.position.y+=.078;a.shadow.visible=pet.root.visible&&!asleep
      a.yaw+=Math.atan2(Math.sin(yaw-a.yaw),Math.cos(yaw-a.yaw))*(quiet()?1:Math.min(1,dt*11))
      pet.pose(t+i,a.yaw,.28*Math.cos(t+i),action==='Наклон'?2.35:0,joy,asleep&&action!=='Сказка',1,a.stride,moving?1:0,paw)
      notes.push(moving?(p.y>0&&p.y<5?'На лестнице':'Идёт · '+rooms[a.zone]):action)
    })
    if(message!==notes.join('|')){message=notes.join('|');report(notes)}
    art.animate(t,info.weather,effect,film?.zone??zone)
    renderer.render(scene,camera)
  }
  function tick(now:number){
    frame=requestAnimationFrame(tick)
    if(now-last<40)return
    const dt=Math.min(.09,(now-last)/1000);last=now;t+=dt;draw(dt)
  }
  function resume(){
    cancelAnimationFrame(frame)
    if(!visible||document.hidden)return
    draw()
    if(!stop&&!quiet())frame=requestAnimationFrame(tick)
  }
  const motion=new MutationObserver(resume)
  motion.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']})
  document.addEventListener('visibilitychange',resume);media.addEventListener('change',resume)
  const watch=new IntersectionObserver(([e])=>{visible=e.isIntersecting;resume()})
  watch.observe(canvas)
  const resize=new ResizeObserver(()=>{
    if(!canvas.clientWidth||!canvas.clientHeight)return
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);draw()
  })
  resize.observe(canvas)
  return {
    replay(k:Effect,i:number){cancel();play(k,i);draw()},
    start(before:ProgressSnapshot){enqueue(before);draw()},
    skip(){cancel();draw()},
    focus(n:number){cancel();zone=n;angle=n===0?-.085:0;zoom=1;if(quiet()||stop)cameraView=views[zone].slice();draw()},
    move(r:number,d:number){cancel();angle=THREEClamp(angle+r,-.31,.31);zoom=THREEClamp(zoom+d,.77,1.48);draw()},
    update(next:Decor){
      if(info===next)return
      if(next.season!==0&&info.season===0)actors.forEach((a,i)=>{
        if(['Санки','Коньки','Снежки'].includes(a.action))go(i,{zone:5,activity:'На прогулке'})
      })
      const before=info.home
      if(before.day!==next.home.day)cancel()
      if(film&&completed(next.home,film.key)<film.count)finish()
      queue=queue.filter(k=>completed(next.home,k)>=completed(before,k))
      art.dispose();info=next;art=decorate(next)
      enqueue(before);draw()
    },
    call(call:Call){
      cancel()
      actors.forEach((a,i)=>{
        if(call.pet===undefined||call.pet===i)go(i,call)
        else if(a.zone===5&&call.zone===5&&a.action===call.activity)go(i,{zone:5,activity:'На прогулке'})
      })
      draw()
    },
    pause(flag:boolean){stop=flag;resume()},
    tap(x:number,y:number){
      if(film){cancel();draw();return}
      if(zone){select(0);return}
      const ray=new T.Raycaster()
      ray.setFromCamera(new T.Vector2(x,y),camera)
      const hit=ray.intersectObjects(scene.children,true).find(p=>p.point.z>=-3.2&&p.object instanceof T.InstancedMesh)
      if(!hit)return
      const p=hit.point
      select(p.z>3.1?p.x<2?5:info.home.greenhouse&&p.x>6&&p.z<5.8?7:6:p.y>4.93?p.x<0?3:4:p.x<0?1:2)
    },
    dispose(){
      cancelAnimationFrame(frame);watch.disconnect();resize.disconnect();motion.disconnect()
      document.removeEventListener('visibilitychange',resume);media.removeEventListener('change',resume)
      actors.forEach(a=>a.pet.dispose());floor.dispose();shade.dispose();film?.dispose();art.dispose()
      renderer.dispose()
    }
  }
}
const THREEClamp=T.MathUtils.clamp
