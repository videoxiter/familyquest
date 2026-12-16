import * as T from 'three'
export const green=0x218466,lime=0x7fcf65,red=0xe74653,gold=0xffbe38,cream=0xffedc4,wood=0x914936,blue=0x45badd,ink=0x302640,snow=0xf5fbff
export function landKit(){
  const shapes={box:new T.BoxGeometry(),oval:new T.SphereGeometry(1,10,7),cone:new T.ConeGeometry(1,1,10),drum:new T.CylinderGeometry(1,1,1,12)}
  const materials=new Map<number,T.Material>()
  function group(parent:T.Object3D,x=0,y=0,z=0){
    const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g
  }
  function put(parent:T.Object3D,color:number,x:number,y:number,z:number,w:number,h=w,d=w,shape:keyof typeof shapes='oval',r=0,glow=false){
    const key=glow?-color:color
    if(!materials.has(key))materials.set(key,glow?new T.MeshBasicMaterial({color}):new T.MeshStandardMaterial({color}))
    const m=new T.Mesh(shapes[shape],materials.get(key))
    m.position.set(x,y,z);m.scale.set(w,h,d);m.rotation.z=r;parent.add(m);return m
  }
  function dispose(){Object.values(shapes).forEach(s=>s.dispose());materials.forEach(m=>m.dispose())}
  return {put,group,dispose}
}
export type Kit=ReturnType<typeof landKit>
