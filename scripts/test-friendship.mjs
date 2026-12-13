import { test } from 'node:test'
import assert from 'node:assert/strict'
import { friendship, fitTasks, milestones } from '../src/lib/friendship.ts'

test('Дружба с первого уровня, без потери прошлых дел и с пределом 50',()=>{
  assert.equal(friendship(0).level,1)
  assert.equal(friendship(0).remaining,5)
  assert.equal(friendship(4).remaining,1)
  assert.equal(friendship(500).level,50)
  assert.equal(friendship(500).next,undefined)
  for(const prize of milestones){
    const n=prize[0]
    assert.equal(friendship(n).current,prize)
    if(n>1)assert.equal(friendship(n-1).next,prize)
  }
})

test('Заяц не превышает бюджет и не считает неизвестную длительность нулевой',()=>{
  const tasks=[3,7,10,20,null].map(duration_minutes=>({duration_minutes}))
  assert.deepEqual(fitTasks(tasks,10),tasks.slice(0,2))
  assert.deepEqual(fitTasks(tasks,30),tasks.slice(0,3))
  assert.deepEqual(fitTasks(tasks,2),[])
  assert.equal(tasks.length,5)
})
