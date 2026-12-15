import {test} from 'node:test'
import assert from 'node:assert/strict'
import {localView,queueable} from '../src/lib/offlineView.ts'

const command=(method,args,key='1')=>({member:'me',method,args,key,time:1})
test('Покупка, отметка и снимок восстанавливаются поверх копии без мутации исходных данных',()=>{
 const base={items:[]}
 const jobs=[
 command('life_change',{p_id:'x',p_op:'create',p_data:{kind:'list',title:'Молоко'}}),
 command('life_change',{p_id:'x',p_rev:0,p_op:'take',p_data:{}}),
 command('life_change',{p_id:'x',p_rev:1,p_op:'state',p_data:{state:'bought'}}),
 command('shopping_media',{p_item:'x',p_board:false,p_op:'save',p_data:'jpeg'},'pic')]
 const row=localView('life_state',{},base,jobs,'Я').items[0]
 assert.equal(row.revision,2)
 assert.equal(row.target,'me')
 assert.equal(row.state,'bought')
 assert.deepEqual(base.items,[])
 assert.equal(localView('shopping_media',{p_board:false},{},jobs,'Я').x,'local:pic')
 assert.equal(localView('shopping_media',{p_board:true},{},jobs,'Я').x,undefined)
})
test('Завершение до подтверждения сервера не начисляет монеты',()=>{
 const jobs=[command('claim_assignment',{p_id:'a'}),command('complete_assignment',{p_id:'a'})]
 const [t]=localView('task_hub',{},{tasks:[{id:'a',in_pool:true,status:'pending'}]},jobs,'Я').tasks
 assert.equal(t.mine,true)
 assert.equal(t.offline,true)
 assert.equal(t.status,'submitted')
 assert.equal(t.coins_awarded,undefined)
})
test('Локальные связи шага и аудио принадлежат конкретному делу',()=>{
 const jobs=[command('hub_detail',{p_id:'a',p_op:'Шаг',p_value:'Протереть'},'s'),
 command('hub_detail',{p_id:'a',p_op:'toggle',localRef:'s'}),
 command('task_voice',{p_task:'a',p_op:'send',p_data:'sound'},'v')]
 const [clip,step]=localView('hub_detail',{p_id:'a'},[],jobs,'Я')
 assert.equal(step.checked,true)
 assert.equal(clip.id,'local:v')
 assert.deepEqual(localView('hub_detail',{p_id:'b'},[],jobs,'Я'),[])
 assert.equal(localView('task_voice',{p_task:'a',p_entry:clip.id},undefined,jobs,'Я'),'sound')
})
test('Операции с правами и наградами не отправляются из очереди',()=>{
 for(const method of ['redeem_reward','approve_assignment','create_member','create_invite','push_subscribe'])assert.equal(queueable(method,{}),false)
 assert.equal(queueable('life_change',{p_op:'accept'}),false)
 assert.equal(queueable('task_voice',{p_op:'read'}),false)
})
