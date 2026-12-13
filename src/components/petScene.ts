import type { Look } from '../lib/wardrobe'
import * as T from 'three'
import { createPet, type Species } from './petModel'

export function mountPet(canvas:HTMLCanvasElement,kind:Species,level:number,festive:boolean,look:Look){
  let pet=createPet(kind,level,festive,look)
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'})
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2))
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-2,2,2,-2,.1,30)
  const center=kind==='rabbit'?1.54:kind==='fox'?1.38:1.46
  camera.position.set(0,center+1,8)
  camera.lookAt(0,center,0)
  const sun=new T.DirectionalLight('#fff0d3',2.24)
  sun.position.set(-4,6,5)
  const rim=new T.DirectionalLight('#ffdfaa',3.3)
  rim.position.set(3,3,-4)
  scene.add(pet.root,sun,rim,new T.HemisphereLight('#fffaff','#e9bee5',1.78))
  const base=new T.Mesh(new T.CylinderGeometry(1.47,1.42,.132,80),new T.MeshStandardMaterial({color:'#69babf'}))
  base.position.y=-.07
  const snow=new T.Mesh(new T.CylinderGeometry(1.48,1.49,.068,80),new T.MeshStandardMaterial({color:'#defcff'}))
  snow.position.y=-.02
  const shade=new T.Mesh(new T.CircleGeometry(.82,48),new T.MeshBasicMaterial({color:'#42204c',transparent:true,opacity:.22}))
  shade.rotation.x=-Math.PI/2
  shade.position.y=.019
  scene.add(base,snow,shade)
  const media=matchMedia('(prefers-reduced-motion: reduce)')
  let angle=-.23,x=0,y=0,time=0,last=0,frame=0,visible=false,paused=false,sleep=false,happy=-10
  let started=-10
  function draw(){
    const joy=Math.max(0,1-(time-happy)*1.44)
    pet.pose(time,angle,x,y,Math.sin(joy*Math.PI),sleep && !joy,Math.min(1,(time-started)/1.4))
    renderer.render(scene,camera)
  }
  function tick(now:number){
    frame=requestAnimationFrame(tick)
    if(now-last<32)return
    time+=Math.min(.066,(now-last)/1000)
    last=now
    draw()
  }
  function refresh(){
    cancelAnimationFrame(frame)
    paused=media.matches || document.documentElement.dataset.motion==='off'
    if(paused){ x=y=0; happy=started=-10 }
    if(!visible || document.hidden)return
    draw()
    if(!paused)frame=requestAnimationFrame(tick)
  }
  const motion=new MutationObserver(refresh)
  motion.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']})
  document.addEventListener('visibilitychange',refresh)
  media.addEventListener('change',refresh)
  const view=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()})
  view.observe(canvas)
  const resize=new ResizeObserver(()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    const half=Math.max(kind==='rabbit'?1.94:kind==='fox'?1.75:1.84,1.62*h/w)
    camera.top=half;camera.bottom=-half
    camera.right=half*w/h;camera.left=-camera.right
    camera.updateProjectionMatrix()
    renderer.setSize(w,h,false)
    draw()
  })
  resize.observe(canvas)
  return {
    dress(style:Look){
      scene.remove(pet.root)
      pet.dispose()
      pet=createPet(kind,level,festive,style)
      scene.add(pet.root)
      draw()
    },
    trick(){if(!paused)started=time},
    turn(delta:number){angle=delta?angle+delta:-.23;draw()},
    gaze(a:number,b:number){if(!paused){x=a;y=b}},
    react(asleep:boolean,active:boolean){
      sleep=asleep
      happy=active&&!paused?time:-10
      draw()
    },
    dispose(){
      cancelAnimationFrame(frame)
      view.disconnect(); resize.disconnect(); motion.disconnect()
      document.removeEventListener('visibilitychange',refresh)
      media.removeEventListener('change',refresh)
      pet.dispose()
      for(const m of [base,snow,shade]){m.geometry.dispose();m.material.dispose()}
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
