import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseCampTasks } from '../src/lib/campChoices.ts'

const today = '2026-12-04'
const solo = (id, fields = {}) => ({
  id, status: 'pending', mine: false, in_pool: true, personal_work_mode: null,
  due_date: today, due_at: null, weight: 5, overdue: false, ...fields,
})
const team = (id, fields = {}) => ({ id, status: 'pending', due_date: today, due_at: null, participants: [], ...fields })
const choices = (tasks, teams = []) => chooseCampTasks(tasks, teams, 'me', today)
const me = { id: 'me', finished: false }
const teammate = { id: 'other', finished: false }

test('Быстрое и обычное берутся из разных доступных дел', () => {
  const result = choices([
    solo('less-urgent', { weight: 4 }),
    solo('quick', { weight: 2 }),
    solo('assigned', { mine: true, in_pool: false }),
    solo('review', { weight: 1, mine: true, in_pool: false, status: 'submitted' }),
    solo('foreign', { weight: 1, in_pool: false }),
    solo('rework', { mine: true, in_pool: false, status: 'rejected' }),
  ])
  assert.equal(result.quick.id, 'quick')
  assert.equal(result.ordinary.id, 'rework')
})

test('Неподходящий слот пуст, оставшееся лёгкое дело можно показать как обычное', () => {
  const heavy = solo('heavy')
  const light = solo('light', { weight: 1 })
  const another = solo('another', { weight: 2 })
  assert.equal(choices([heavy]).quick, undefined)
  assert.equal(choices([heavy]).ordinary.id, 'heavy')
  assert.equal(choices([light]).ordinary, undefined)
  assert.equal(choices([another, light]).ordinary.id, 'another')
  assert.equal(choices([solo('unpriced', { weight: 0 })]).quick, undefined)
})

test('Будущее, отменённое и просроченное дело исключаются, сегодняшнее ежедневное остаётся', () => {
  const result = choices([
    solo('future', { due_date: '2026-12-05', weight: 1 }),
    solo('cancelled', { weight: 1, status: 'cancelled' }),
    solo('closed', { weight: 1, status: 'approved' }),
    solo('overdue', { weight: 1, overdue: true }),
    solo('old-daily', { weight: 1, overdue: true, keep_all_day: true, due_date: '2026-12-03' }),
    solo('daily', { weight: 3, overdue: true, keep_all_day: true }),
    solo('team-not-solo', { weight: 1, personal_work_mode: 'together' }),
  ])
  assert.equal(result.quick.id, 'daily')
  assert.equal(result.ordinary, undefined)
})

test('Совместная карточка предлагает закончить свою часть или присоединиться к открытому делу', () => {
  const otherTasks = [
    team('empty'),
    team('company', { participants: [teammate] }),
    team('finished', { participants: [{ ...me, finished: true }, teammate] }),
    team('future', { due_date: '2026-12-05', participants: [me] }),
    team('cancelled', { status: 'cancelled', participants: [me] }),
  ]
  const active = choices([], [...otherTasks, team('active', { participants: [me] })]).together
  assert.equal(active.task.id, 'active')
  assert.equal(active.action, 'finish')
  const join = choices([], otherTasks).together
  assert.equal(join.task.id, 'company')
  assert.equal(join.action, 'join')
  assert.equal(choices([], otherTasks.slice(2)).together, undefined)
})

test('Подбор по времени учитывает точную границу и исключает дела без длительности', () => {
  const tasks = [solo('unknown', { weight: 1 }), solo('fits', { duration_minutes: 15 }), solo('long', { duration_minutes: 16 })]
  const teams = [team('unknown'), team('long', { duration_minutes: 30 }), team('fits', { duration_minutes: 10 })]
  const result = chooseCampTasks(tasks, teams, 'me', today, 15)
  assert.equal(result.quick.id, 'fits')
  assert.equal(result.ordinary, undefined)
  assert.equal(result.together.task.id, 'fits')
  assert.equal(chooseCampTasks(tasks, teams, 'me', today, 5).together, undefined)
})
