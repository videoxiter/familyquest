import {test} from 'node:test'
import assert from 'node:assert/strict'
import {edge,growRow,buildZones,columns,limit,locationOf,rotate,place} from '../src/lib/homeLayout.ts'

test('Площадки не пересекаются на одном этаже и оставляют свободной лестницу',()=>{
  const keys=new Set()
  for(const zone of buildZones){
    assert.equal(limit(zone)%columns(zone),0)
    for(let i=0;i<limit(zone);i++){
      const {x,z}=locationOf(zone,i)
      assert.ok(zone===5?z>=12:z>=3.94&&Math.abs(x)>3)
      const key=[x,z,[3,4,10,11].includes(zone)].join('/')
      assert.ok(!keys.has(key))
      keys.add(key)
    }
  }
})
test('Обмен, поворот и перенос личного кресла без копирования',()=>{
  const cells=[93,2,0,0]
  assert.deepEqual(place(cells,1,0,1),[2,93,0,0])
  assert.deepEqual(place(cells,-1,3,13),[0,2,0,93])
  assert.deepEqual(cells,[93,2,0,0])
  for(let i=1;i<=15;i++)for(let c=0;c<4;c++){
    const v=i+80*c
    assert.equal(rotate(rotate(rotate(rotate(v)))),v)
    assert.equal(rotate(v)%20,i)
  }
})
test('Угловая площадка растёт без разрывов, край с мебелью защищён',()=>{
  const cells=[1,0,0,0,0,0,0,0]
  const cut=edge(cells,4,0,false)
  assert.deepEqual(cut,[1,0,0,0,-1,0,0,0])
  assert.equal(edge(cut,4,0,false),cut)
  assert.deepEqual(edge(cut,4,0,true),cells)
  assert.deepEqual(growRow(cut,4),[...cells,-1,0,0,0])
})
