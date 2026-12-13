import {test} from 'node:test'
import assert from 'node:assert/strict'
import {route,freeSpot,distance,pass} from '../src/lib/roomPath.ts'

test('Прогулка огибает препятствия на всех отрезках',()=>{
  const start={x:-3,z:1},goal={x:3,z:1}
  const obstacle={x:0,z:1,radius:1.4}
  const path=route(start,goal,[obstacle])
  assert(path.length>1)
  let a=start
  for(const b of path){
    for(let i=0;i<=100;i++){
      const p={x:a.x+(b.x-a.x)*i/100,z:a.z+(b.z-a.z)*i/100}
      assert(distance(p,obstacle)>=obstacle.radius)
    }
    a=b
  }
  assert(distance(a,goal)<.25)
})
test('Свободное место и недостижимая цель',()=>{
  const seat={x:0,z:1,radius:1.4}
  assert(distance(freeSpot(seat,[seat]),seat)>=seat.radius)
  const path=route({x:-3,z:1},seat,[seat])
  assert(distance(path.at(-1),seat)>=seat.radius)
  assert.deepEqual(route({x:0,z:0},{x:0,z:0},[]),[])
})
test('Мяч летит по дуге, достигает партнёра и возвращается',()=>{
  const a={x:1,z:0},b={x:4,z:2}
  assert.equal(pass(a,b,0).x,1)
  assert.equal(pass(a,b,1).x,4)
  assert.equal(pass(a,b,2).x,1)
  assert(pass(a,b,.5).y>pass(a,b,0).y)
  assert.deepEqual(pass(a,a,.5),{x:1,z:0,y:2.22})
})
