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
import {bond,nature,rank,saveShots,shots} from '../src/lib/petFeelings.ts'

test('Дружба различает двух одинаковых зверят и не зависит от порядка',()=>{
  assert.equal(bond('fox','1:cat'),bond('1:cat','fox'))
  assert.notEqual(bond('fox','1:cat'),bond('fox','2:cat'))
  assert.notEqual(bond('fox','1:cat'),bond('fox','1:owl'))
  assert.deepEqual([0,1,2,3,5,6].map(rank),['Знакомство','Приятели','Приятели','Друзья','Друзья','Неразлучные'])
  assert.equal(new Set(Object.values(nature).map(v=>v[0])).size,6)
})

test('Альбом разделён по профилям, хранит до 12 кадров и исключает посторонние ссылки',()=>{
  const data=new Map()
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    setItem:(key,value)=>data.set(key,value),getItem:key=>data.get(key)
  }})
  try{
    saveShots('one',Array.from({length:13},(_,id)=>({id,image:'data:image/jpeg;base64,abc'})))
    assert.equal(shots('one').length,12)
    assert.equal(shots('one').at(-1).id,11)
    assert.equal(shots('two').length,0)
    saveShots('two',[{image:'https://example.org'}])
    assert.equal(shots('two').length,0)
  }finally{
    if(original)Object.defineProperty(globalThis,'localStorage',original)
    else delete globalThis.localStorage
  }
})
import {season,spot,itinerary,upstairs,level,stair,rooms,activities,projects,progress} from '../src/lib/homeWorld.ts'

test('Дом меняет сезон на границах месяцев по дате семьи',()=>{
  assert.deepEqual(Array.from({length:12},(_,i)=>season('2027-'+String(i+1).padStart(2,'0')+'-01')),
    [0,0,1,1,1,2,2,2,3,3,3,0])
})

test('Все маршруты дома заканчиваются в нужной комнате и проходят лестницу без прыжков между этажами',()=>{
  for(let i=0;i<4;i++)for(let a=1;a<rooms.length;a++)for(let b=1;b<rooms.length;b++){
    const path=itinerary(a,b,i)
    assert.deepEqual(path.at(-1),spot(b,i))
    let previous=spot(a,i)
    for(const point of path){
      assert(point.every(Number.isFinite))
      assert(Math.abs(previous[1]-point[1])<=level/14+.001)
      previous=point
    }
    const heights=path.filter(p=>p[1]>0&&p[1]<level)
    assert.equal(heights.length,upstairs(a)===upstairs(b)?0:stair.length-2)
  }
})

import {completed,newScenes,changes,workNames} from '../src/lib/homeWorld.ts'
test('У каждого эффекта есть сцена. Проверка и одобрение дают один показ',()=>{
  assert.deepEqual(Object.keys(workNames).sort(),Object.keys(changes).sort())
  for(const key of Object.keys(changes)){
    const state=(todo,review,finished)=>({day:'2026-12-15',effects:{[key]:{todo,review,finished}}})
    const start=state(3,0,0),review=state(2,1,0),done=state(2,0,1)
    assert.deepEqual(newScenes(start,review),[key])
    assert.deepEqual(newScenes(review,done),[])
    assert.deepEqual(newScenes(review,start),[])
    assert.deepEqual(newScenes(done,state(1,1,1)),[key])
    assert.equal(completed(state(0,1,2),key),3)
    assert.deepEqual(newScenes(start,{...done,day:'2026-12-16'}),[])
  }
})
test('Нейтральные огоньки не подменяются бытовой категорией',()=>{
  const day='2026-12-15'
  assert.deepEqual(newScenes({day},{day,effects:{home:{todo:0,review:0,finished:1}}}),['home'])
})

import {addHearts,advance,choosePartner,familyClock,gatherings,initialNeeds,missed,plan,readyToParty,routine} from '../src/lib/homeLife.ts'
test('Вся семья проходит в пристройки и на участок, у встреч есть комната',()=>{
  assert.equal(rooms.length,activities.length)
  for(const [zone] of gatherings)assert(rooms[zone])
  for(let z=1;z<rooms.length;z++){
    const slots=new Set(Array.from({length:4},(_,i)=>spot(z,i).join()))
    assert.equal(slots.size,4)
  }
})
test('Сон, обед, погода и интересы меняют планы без ухода показателей за границы',()=>{
  const n=initialNeeds(0)
  assert.equal(plan('rabbit',n,23,1,0,false,false,true,0),3)
  assert.equal(plan('rabbit',n,9,1,0,false,false,true,0),14)
  assert.equal(plan('rabbit',n,9,1,0,true,false,true,0),11)
  advance(n,4,true,false,400)
  assert.equal(n.energy,0)
  advance(n,3,false,false,200)
  assert.equal(n.energy,100)
  assert.equal(plan('cat',n,9,1,0,false,false,true,0),2)
  advance(n,2,false,true,200)
  assert.equal(n.food,100);assert.equal(n.company,100)
  assert.equal(routine(21),10);assert.equal(routine(22),3)
})
test('Дружба пар опирается на видимые токены, включая два одинаковых вида',()=>{
  const tokens=['fox','a:cat','b:cat']
  const scores=addHearts({}, {'a:cat|fox':5,'b:cat|fox':2,'c:cat|fox':6},tokens)
  assert.equal(choosePartner(tokens,scores,0,1),1)
  assert.equal(choosePartner(['fox'],scores,0,1),undefined)
  assert.equal(scores['c:cat|fox'],undefined)
  assert.deepEqual(addHearts(scores,{'a:cat|fox':1},tokens),scores)
})
test('Стройки используют одобренные дела, праздник ждёт проверки',()=>{
  for(const p of projects){
    assert.equal(progress(p.start,p),0)
    assert.equal(progress(p.start+p.cost/2,p),.5)
    assert.equal(progress(p.start+p.cost+10,p),1)
  }
  assert(!readyToParty({}))
  assert(!readyToParty({home:{todo:0,review:1,finished:2}}))
  assert(!readyToParty({home:{todo:1,review:0,finished:2}}))
  assert(readyToParty({home:{todo:0,review:0,finished:2}}))
})
test('Распорядок после перерыва использует часы семьи и не создаёт лишние записи',()=>{
  const clock=familyClock('Europe/Moscow'),now=Date.parse('2026-12-15T20:30:00Z')
  assert.equal(clock(now),23.5)
  assert.deepEqual(missed(0,now,clock,activities),[])
  assert.deepEqual(missed(now-1000,now,clock,activities),[])
  const events=missed(now-86400000,now,clock,activities)
  assert.equal(events.length,4)
  assert.equal(events[0].title,'Сон')
  assert(events.every(e=>e.at<=now&&e.title))
})
