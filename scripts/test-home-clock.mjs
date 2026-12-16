import {test} from 'node:test'
import assert from 'node:assert/strict'
import {commonGuests,seconds,line} from '../src/lib/homeClock.ts'

test('Два зрителя с разным временем входа видят одну точку маршрута',()=>{
  const events=[{at:1700000000000}]
  const a={events,now:events[0].at+3000,base:1200}
  const b={events,now:events[0].at+7100,base:300}
  const path=line([[0,0,1],[2,0,1],[2,0,1],[2,5,1],[19,5,1],[19,5,12]],14)
  for(let t=0;t<4000;t+=17){
    assert.deepEqual(path(seconds(a,5300+t)),path(seconds(b,300+t)))
  }
  assert.deepEqual(path(0).point,[0,0,1])
  assert.deepEqual(path(200).point,[19,5,12])
  assert.equal(path(200).moving,false)
})
test('После фоновой вкладки позиция восстанавливается сразу, в том числе на лестнице',()=>{
  const path=line([[1,0,1],[1,5,1],[1,5,6]],2)
  assert.deepEqual(path(.5).point,[1,2.5,1])
  assert.deepEqual(path(1.5).point,[1,5,3.5])
  assert.equal(path(-.1).moving,false)
  assert.equal(line([[0,0,0],[0,0,0]],1)(0).moving,false)
})
test('Видимые питомцы в одинаковом порядке, включая владельца. Скрытый исключён',()=>{
  const a={token:'a:cat'},b={token:'b:cat'},c={token:'c:owl'}
  assert.deepEqual(commonGuests([c,b],[a],true),commonGuests([a,c],[b],true))
  assert.deepEqual(commonGuests([c,b],[a],false),[b,c])
  assert.deepEqual(commonGuests([],[{token:''}],true),[])
  assert.deepEqual(commonGuests([c,b,a],[{token:'z:cat'}],true),[a,b,c])
})
