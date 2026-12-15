import {test} from 'node:test'
import assert from 'node:assert/strict'
import {routes,chooseTrip} from '../src/lib/exploreLayout.ts'

test('От калитки до дальнего угла по плитке и в обход клумбы',()=>{
  const map=routes([0,8,8,12,8,0,0,8,0,0,8,0,0,0,0,8,0,0],true)
  assert.deepEqual(map.walks.find(s=>s.item===0).path,[3,9,8,14,13,12,6,0])
  assert.ok(!map.walks.some(s=>s.item===5))
  assert.equal(map.objects.filter(s=>s.item===2).length,1)
  assert.ok(map.pairs.every(([a,b])=>Math.abs(a.item-b.item)===6||Math.floor(a.item/6)===Math.floor(b.item/6)))
})
test('Закрытая калитка, вырезы и диагонали не дают прохода',()=>{
  assert.deepEqual(chooseTrip(routes([0,0,0,9,0,0],true),0,true),[])
  const map=routes([-1,0,3,-1,-1,2,0,-1],false)
  assert.equal(map.walks.length,1)
  assert.equal(map.pairs.length,0)
  assert.equal(chooseTrip(map,0,true).length,1)
})
test('Кресло доступно со стороны сиденья, ориентация учитывает цвет',()=>{
  for(let turn=0;turn<4;turn++){
    const cells=Array(12).fill(0)
    cells[5]=161+20*turn
    const [chair]=routes(cells,false).objects
    assert.equal(chair.path.at(-1),[9,6,1,4][turn])
    assert.equal(chair.kind,1)
  }
  assert.equal(routes([1,0,0,0],false).objects.length,0)
})
test('Пара занимает разные соседние места, дальний питомец заходит первым',()=>{
  const map=routes([0,0,0,0,0,0,0,0],false)
  for(let i=0;i<map.pairs.length;i++){
    const [a,b]=chooseTrip(map,i,true)
    assert.ok(a.path.length>=b.path.length)
    assert.ok([1,4].includes(Math.abs(a.item-b.item)))
    assert.ok(!b.path.includes(a.item))
  }
})
test('Варианты планировки дают только непрерывные пути по доступным клеткам',()=>{
  for(let mask=0;mask<4096;mask++){
    const cells=Array.from({length:12},(_,i)=>mask&(1<<i)?3:0)
    for(const {path} of routes(cells,false).walks){
      assert.ok(path[0]<4)
      for(const [j,i] of path.entries()){
        assert.equal(cells[i],0)
        if(j)assert.equal(Math.abs(i%4-path[j-1]%4)+Math.abs(Math.floor(i/4)-Math.floor(path[j-1]/4)),1)
      }
    }
  }
})
