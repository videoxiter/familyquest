import { plural } from '../lib/format'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useOutletContext } from 'react-router-dom'
import { prettyError, rpc } from '../lib/api'
import { useAction } from '../lib/queries'
import type { Profile } from '../lib/types'
import { useSavings } from '../components/FamilySavings'
import { Button, Card, ProgressBar, Spinner } from '../components/ui'

const coins = (value: number) => value + ' ' + plural(value,'монета','монеты','монет')

type Week = { start: string; done: number; mine: number; days: number; coins: number; thanks: number }

function Highlights({ id }: { id: string }) {
  const weeks = useQuery({ queryKey: ['family-highlights',id], queryFn: () => rpc<Week[]>('family_highlights'), refetchInterval: 60000 })
  const [index, choose] = useState(0)
  const week = weeks.data?.[index]
  if (!week) return weeks.isError ? <Button onClick={() => void weeks.refetch()}>Повторить загрузку итогов</Button> : <Spinner />
  const previous = weeks.data?.[1]
  return <Card className="space-y-3">
    <h2 className="text-xl font-semibold">Итоги недели</h2>
    <div className="flex gap-2">
      {['Эта неделя','Прошлая'].map((name,i) => <Button key={name} variant={index===i?'primary':'soft'}
        aria-pressed={index===i} onClick={() => choose(i)}>{name}</Button>)}
    </div>
    <p className="text-sm text-mist-300">С {week.start.split('-').reverse().join('.')} · по времени семьи</p>
    <div className="grid grid-cols-3 gap-2 text-center">
      {[[week.done,'Дела'],[week.days,'Дни с делами'],[week.thanks,'Спасибо']].map(([value,label]) =>
        <div key={label} className="rounded-xl bg-white/5 px-1 py-3 text-xs">
          <strong className="block text-2xl text-teal-200">{value}</strong>{label}
        </div>)}
    </div>
    <p>Твои дела · {week.mine}　Награды · {coins(week.coins)}</p>
    {index===0 && previous && <p className="text-sm text-mist-300">За всю прошлую неделю у тебя было дел · {previous.mine}, наград в монетах · {previous.coins}.</p>}
    <p className="text-xs text-mist-300">Дела считаются по дате одобрения. Награды — начисленные тебе монеты за задания до расходов и возвратов.</p>
  </Card>
}

const input = 'mt-1 block w-full min-w-0 rounded-xl border border-white/20 bg-ink-950 p-3'
export default function Goals() {
  const me = useOutletContext<Profile>()
  const bank = useSavings(me.id)
  const admin = me.role==='admin'
  const [title, setTitle] = useState('')
  const [target, setTarget] = useState('')
  const [amount, setAmount] = useState('')
  const [notice, report] = useState('')
  const action = useAction(async ({ fn, args, success }: { fn:string; args:Record<string,unknown>; success:string }) => {
    report('')
    await rpc(fn,args)
    return success
  })
  const data = bank.data
  const goal = data?.goal
  const ready = goal && goal.saved===goal.target
  const n = Number(amount)
  const valid = Number.isInteger(n) && n>0
  function send(fn:string,args:Record<string,unknown>,success:string) {
    if (action.isPending) return
    action.mutate({fn,args,success},{
      onSuccess: message => {
        setAmount('')
        setTarget('')
        setTitle('')
        report(message)
      },
      onSettled: () => void bank.refetch(),
    })
  }
  function change(kind:'give'|'take'|'cancel'|'spend') {
    if (!goal || !data) return
    const messages = {
      give: ['Сумма взноса · ' + n + '. Подтвердить? На балансе останется ' + (data.balance-n) + '.', 'Взнос принят.'],
      take: ['Вернуть на свой баланс? Сумма · ' + n, 'Монеты возвращены.'],
      cancel: ['Отменить сбор и вернуть всем их взносы?', 'Цель отменена. Взносы возвращены.'],
      spend: ['Семья уже получила награду? После подтверждения вернуть взносы нельзя.', 'Награда получена! Цель сохранена в истории.'],
    }
    if (window.confirm('«' + goal.title + '»\n' + messages[kind][0])) {
      send('change_family_goal',{p_id:goal.id,p_revision:goal.revision,p_action:kind,
        p_amount: kind==='take'||kind==='give'?n:0},messages[kind][1])
    }
  }
  return <div className="space-y-4">
    <Link className="inline-flex min-h-11 items-center text-accent" to="/board">← Семья</Link>
    <h1 className="text-2xl font-bold">Общая копилка</h1>
    {bank.isError && <Button onClick={() => void bank.refetch()}>Обновить копилку</Button>}
    {!data && bank.isLoading && <Spinner />}
    {data && <Card className="border-teal-300/25 bg-gradient-to-br from-teal-900/70 to-slate-900">
      <fieldset disabled={action.isPending || bank.isError || bank.isFetching} className="min-w-0 space-y-3">
        {goal ? <>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className={'text-4xl ' + (ready?'goal-party':'')}>{ready?'🎉':'🎯'}</span>
            <div className="min-w-0">
              <h2 className="break-words text-xl font-bold">{goal.title}</h2>
              <p className="text-amber-200">{goal.saved} из {coins(goal.target)}</p>
            </div>
          </div>
          <div className="relative">
            {notice==='Взнос принят.' && <span className="deposit-coins" aria-hidden="true"><i/><i/><i/></span>}
            <ProgressBar value={goal.saved} max={goal.target}/>
          </div>
          <p role="status">{ready?'Собрали! Осталось получить награду всей семьёй.':'Осталось собрать · '+coins(goal.target-goal.saved)}</p>
          <div className="flex flex-wrap gap-x-4 text-sm"><span>Твой вклад · {coins(goal.mine)}</span><span>Баланс · {coins(data.balance)}</span></div>
          {(!ready || goal.mine>0) && <>
            <label className="block text-sm">Сумма в монетах
              <input className={input} inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value.replace(/\D/g,'').slice(0,7))}/>
            </label>
            {!ready && <p className="text-xs text-mist-300">Можно внести до {Math.min(data.balance,goal.target-goal.saved)}. Для возврата укажи сумму в пределах своего вклада.</p>}
            <div className="flex flex-wrap gap-2">
              {!ready && <Button disabled={!valid || n>data.balance || n>goal.target-goal.saved} onClick={()=>change('give')}>Внести</Button>}
              {goal.mine>0 && <Button variant="soft" disabled={!valid || n>goal.mine} onClick={()=>change('take')}>Вернуть себе</Button>}
            </div>
          </>}
          <p className="text-sm text-mist-300">Взнос добровольный. До подтверждения награды можно вернуть свой вклад целиком или частично.</p>
          {admin && <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
            {ready && <Button onClick={()=>change('spend')}>Награда получена</Button>}
            <Button variant="ghost" onClick={()=>change('cancel')}>Отменить сбор</Button>
          </div>}
        </> : admin ? <>
          <h2 className="text-lg font-semibold">На что собираем вместе?</h2>
          <label className="block">Название цели<input className={input} placeholder="Поход в кино" maxLength={90} value={title} onChange={e=>setTitle(e.target.value)}/></label>
          <label className="block">Нужно монет<input className={input} inputMode="numeric" value={target} onChange={e=>setTarget(e.target.value.replace(/\D/g,'').slice(0,7))}/></label>
          <Button disabled={!title.trim() || +target<1 || +target>1000000}
            onClick={()=>send('start_family_goal',{p_id:crypto.randomUUID(),p_title:title.trim(),p_target:+target},'Сбор открыт.')}>Создать цель</Button>
        </> : <p>Пока нет общей цели. Обсудите награду всей семьёй, затем администратор откроет сбор.</p>}
      </fieldset>
      {notice && <p role="status" className="mt-3 text-teal-200">{notice}</p>}
      {action.isError && <p role="alert" className="mt-3 text-amber-200">{prettyError(action.error)}</p>}
    </Card>}
    <Highlights id={me.id} />
    <Link to="/pulse" className="block rounded-xl bg-teal-300/10 p-4 text-teal-100">Активность и медали →</Link>
    {!!data?.history.length && <details>
      <summary className="cursor-pointer py-3 font-semibold">История целей · последние {data.history.length}</summary>
      {data.history.map(h=><p key={h.closed_at} className="break-words py-2">{new Date(h.closed_at).toLocaleDateString('ru-RU',{timeZone:me.family.timezone})} · {h.title} · {coins(h.saved)} · {h.state==='spent'?'Получено':'Возвращено'}</p>)}
    </details>}
    <Link className="inline-flex min-h-11 items-center text-accent" to="/progress/history">Мои операции →</Link>
  </div>
}
