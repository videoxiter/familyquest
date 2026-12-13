export type Spot={x:number;z:number}
export type Block=Spot & {radius:number}
export const distance=(a:Spot,b:Spot)=>Math.hypot(a.x-b.x,a.z-b.z)

function clear(a:Spot,b:Spot,blocks:Block[]){
  const x=b.x-a.x,z=b.z-a.z
  return blocks.every(o=>{
    const f=Math.max(0,Math.min(1,((o.x-a.x)*x+(o.z-a.z)*z)/(x*x+z*z||1)))
    return Math.hypot(a.x+f*x-o.x,a.z+f*z-o.z)>=o.radius
  })
}

// Search reachable floor cells, then remove corners with a clear line of sight.
export function route(start:Spot,goal:Spot,blocks:Block[]){
  const nodes=[{...start,parent:-1}]
  const seen=new Set<string>()
  let best=0
  for(let i=0;i<nodes.length;i++){
    const p=nodes[i]
    if(distance(p,goal)<distance(nodes[best],goal))best=i
    if(distance(p,goal)<.18)break
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
      const x=p.x+dx*.32,z=p.z+dz*.32
      if(Math.abs(x)>4.85||z<-.97||z>3)continue
      const key=Math.round(x*100)+','+Math.round(z*100)
      if(seen.has(key)||!clear(p,{x,z},blocks))continue
      seen.add(key)
      nodes.push({x,z,parent:i})
    }
  }
  const steps:Spot[]=[]
  while(best>0){
    const dest=nodes[best]
    steps.unshift({x:dest.x,z:dest.z})
    best=dest.parent
    while(best>0&&clear(nodes[best].parent>=0?nodes[nodes[best].parent]:start,dest,blocks))best=nodes[best].parent
  }
  return steps
}

export function freeSpot(wanted:Spot,blocks:Block[]){
  let best:Spot|undefined
  let score=Infinity
  for(let x=-4.8;x<=4.81;x+=.24)for(let z=-.96;z<=3;z+=.24){
    const p={x,z},d=distance(p,wanted)
    if(d<score&&clear(p,p,blocks)){best=p;score=d}
  }
  return best??wanted
}

export function pass(a:Spot,b:Spot,f:number){
  const u=f-Math.floor(f)
  const k=Math.floor(f)%2?1-u:u
  return {x:a.x+(b.x-a.x)*k,z:a.z+(b.z-a.z)*k,y:.64+4*u*(1-u)*1.58}
}
