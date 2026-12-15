import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc } from '../lib/api'
import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { claimTask, completeTask, prettyError } from '../lib/api'
import { useAction } from '../lib/queries'
import { playSound } from '../lib/audio'
import type { Profile, Task } from '../lib/types'
import { TaskArtFor } from './TaskArtwork'
import { Button } from './ui'

type Snapshot = {timer:Timer|null; revision:number; now:number}
function localize(state:Snapshot) {
  const offset = state.now-Date.now()
  if (state.timer?.until) state.timer.until-=offset
  return state
}

type Timer = { id: string; until: number; paused?: number }

function readTimer(key: string): Timer | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    return typeof value?.id === 'string' && Number.isFinite(value.until) ? value : null
  } catch { return null }
}

export function FocusTask({ tasks }: { tasks: Task[] }) {
  const me = useOutletContext<Profile>()
  const key = 'fq:timer:' + me.id
  const [legacy] = useState(() => readTimer(key))
  const client = useQueryClient()
  const queryKey = ['focus',me.id]
  const state = useQuery({queryKey, queryFn:async ()=>localize(await rpc<Snapshot>('focus_state')),
    refetchInterval:10000,refetchOnWindowFocus:'always'})
  const timer = state.data?.timer ?? null
  const transfer = state.data?.revision===0 && legacy && tasks.some(t=>t.id===legacy.id && t.mine) ? legacy : null
  const command = useMutation({
    mutationFn:async (params:Record<string,unknown>)=>localize(await rpc<Snapshot>('change_focus',params)),
    onSuccess:async snapshot=>{
      await client.cancelQueries({queryKey})
      client.setQueryData<Snapshot>(queryKey,old=>old && old.revision>snapshot.revision ? old : snapshot)
      void client.invalidateQueries({queryKey:['task-hub',me.id]})
      void client.invalidateQueries({queryKey:['hub-focus',me.id]})
      setNow(Date.now())
      try { localStorage.removeItem(key) } catch { /* Отсчёт хранится в профиле. */ }
    },
    onError: reason=>{setError(prettyError(reason)); void state.refetch()},
  })
  const [selected, setSelected] = useState<string>()
  const [now, setNow] = useState(Date.now)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const claim = useAction(claimTask)
  const finish = useAction(completeTask)
  const busy = claim.isPending || finish.isPending || command.isPending
  const running = tasks.find(item => item.id === timer?.id && item.mine)
  const task = tasks.find(item => item.id === selected)
  const seconds = timer?.paused ?? Math.max(0, Math.ceil(((timer?.until ?? 0) - now) / 1000))
  const clock = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')

  useEffect(()=>{setNow(Date.now())},[timer?.until])

  useEffect(() => {
    if (!timer || timer.paused || !running || !seconds) return
    const tick = () => setNow(Date.now())
    const handle = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(handle)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [timer, running?.id, seconds > 0])

  function change(id:string, action:string, duration=0) {
    if (!state.data || command.isPending) return
    setError('')
    command.mutate({p_task:id,p_revision:state.data.revision,p_action:action,p_seconds:duration})
  }

  function show(item?: Task) {
    setError('')
    setResult('')
    setSelected(item?.id)
    if (!dialog.current?.open) dialog.current?.showModal()
  }

  async function act(item: Task) {
    setError('')
    try {
      if (item.in_pool) {
        await claim.mutateAsync(item.id)
        return
      }
      const response = await finish.mutateAsync(item.id)
      if(response.status==='queued'){setResult('Сохранено на устройстве');return}
      setResult(response.status === 'approved'
        ? 'Готово! +' + response.coins + ' монет · +' + response.xp + ' опыта'
        : 'Дело отправлено на проверку')
      void playSound(response.status === 'approved' ? 'award' : 'submit')
    } catch (reason) { setError(prettyError(reason)) }
  }

  const next = tasks.filter(item => item.id !== selected)
  return <>
    <Button className="w-full min-w-0 break-words" variant="soft" disabled={!tasks.length} onClick={() => show(running ?? tasks.find(t=>t.id===transfer?.id) ?? tasks[0])}>
      {running ? (timer?.paused ? 'Пауза · ' + clock : seconds ? clock : 'Время вышло') + ' · ' + running.title : 'Одно дело'}
    </Button>
    <dialog ref={dialog} className="focus-task" onCancel={event => { if (busy) event.preventDefault() }} aria-labelledby="focus-title">
      <div className="flex items-center justify-between">
        <h2 id="focus-title" className="font-semibold">Одно дело</h2>
        <Button variant="ghost" disabled={busy} onClick={() => dialog.current?.close()}>Свернуть</Button>
      </div>
      {tasks.length > 1 && !result && <select aria-label="Выбрать дело" className="mt-4 min-h-11 w-full rounded-lg bg-ink-950 px-2"
        disabled={busy} value={task?.id ?? ''} onChange={event => show(tasks.find(item => item.id === event.target.value))}>
        {!task && <option value="">Выбери дело</option>}
        {tasks.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>}
      {result ? <p role="status" className="animate-pop py-10 text-xl text-accent">★ {result}</p>
        : task ? <div className="space-y-4 py-4" key={task.id}>
          <TaskArtFor task={task} />
          <h3 className="text-2xl font-bold break-words">{task.title}</h3>
          {task.description && <p className="whitespace-pre-wrap break-words">{task.description}</p>}
          {task.review_reason && <p className="text-amber-200">{task.review_reason}</p>}
          <p>{task.duration_minutes && task.duration_minutes + ' мин · '}Базовая награда · {task.weight} монет</p>
          {state.isError && <Button variant="ghost" onClick={()=>void state.refetch()}>Таймер недоступен · Повторить</Button>}
          {transfer?.id===task.id && <Button variant="soft" disabled={busy} onClick={()=>
            change(task.id,transfer.paused?'import_paused':'start',Math.max(1,transfer.paused??Math.ceil((transfer.until-Date.now())/1000)))}>
            Перенести таймер с устройства
          </Button>}
          {task.mine && state.data && <fieldset className="min-w-0 space-y-3" disabled={busy}>
          {running?.id === task.id ? <>
            <div className="text-4xl tabular-nums text-amber-200" role="timer">{seconds ? clock : 'Время вышло'}</div>
            {seconds > 0 && <Button variant="soft" onClick={()=>change(task.id,timer?.paused?'resume':'pause')}>{timer?.paused ? 'Продолжить' : 'Пауза'}</Button>}
            <div className="flex flex-wrap justify-center gap-2">
              {[5,10,15].map(extra => <Button variant="soft" key={extra} onClick={()=>change(task.id,'extend',extra*60)}>
                Ещё {extra} минут
              </Button>)}
            </div>
            <Button variant="ghost" onClick={()=>change(task.id,'stop')}>Остановить таймер</Button>
          </> : running ? <Button variant="ghost" onClick={() => show(running)}>Вернуться к таймеру · {clock}</Button>
            : <Button className="w-full" variant="soft" onClick={()=>{
              if (!timer || window.confirm('Заменить текущий таймер в профиле?')) change(task.id,'start',(task.duration_minutes??15)*60)
            }}>
              Начать · {task.duration_minutes ?? 15} мин
            </Button>}
          </fieldset>}
          <Button className="w-full" disabled={busy} onClick={() => void act(task)}>
            {task.in_pool ? 'Взять дело' : task.status === 'rejected' ? 'Отправить повторно' : task.approval === 'review' || task.personal_work_mode ? 'На проверку' : 'Я выполнил'}
          </Button>
        </div> : <p className="py-6">Это дело уже недоступно.</p>}
      {error && <p role="alert" className="text-amber-200">{error}</p>}
      {next.length > 0 && <Button disabled={busy} variant="ghost" onClick={() => show(tasks[(tasks.findIndex(item => item.id === selected) + 1) % tasks.length])}>
        {result ? 'Следующее дело' : 'Другое дело'}
      </Button>}
    </dialog>
  </>
}
