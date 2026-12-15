import type { QueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'
import { localView, queueable, target, type Fields, type Pending } from './offlineView'

const reads = new Set(
  'my_profile task_hub my_today my_planned_tasks my_together_tasks family_task_assignees family_board life_state can_cancel_tasks family_week family_feed family_pulse family_highlights family_comparison economy_help_board my_preferences home_view my_rewards my_monthly_camp my_camp_album my_camp_decor my_camp_ballot my_level_style my_reminders focus_state my_family_push_mode task_edit_details camp_review_queue'.split(
    ' ',
  ),
)
function snapshot(method: string, a: Fields) {
  if (reads.has(method)) return true
  if (method === 'hub_detail') return !a.p_op || a.p_op === 'read'
  if (method === 'shopping_media') return !a.p_op || a.p_op === 'read'
  return (
    !Object.keys(a).length &&
    [
      'my_village',
      'my_familiar',
      'my_wardrobe',
      'family_home',
      'home_layout',
      'winter_adventure',
      'winter_festival',
      'fox_house',
      'camp_companion',
      'life_notifications',
      'my_mail',
      'family_savings',
    ].includes(method)
  )
}
const labels: Record<string, string> = {
  hub_start: 'Взять дело и запустить таймер',
  change_focus: 'Таймер',
  complete_assignment: 'Выполнение дела',
  claim_assignment: 'Взять дело',
  release_assignment: 'Вернуть в очередь',
  hub_create: 'Новое дело',
  create_timed_family_task: 'Новое дело',
  update_timed_task_details: 'Изменение дела',
  add_board_item: 'Запись на доске',
  change_board_item: 'Семейная доска',
  task_voice: 'Голосовой комментарий',
  hub_detail: 'Обсуждение дела',
  shopping_media: 'Фото товара',
  life_change: 'Жизнь семьи',
  change_team_participation: 'Командное дело',
}
const listeners = new Set<() => void>()
let user = '',
  member = '',
  name = '',
  client: QueryClient | undefined
let db: Promise<IDBDatabase> | undefined
let state = { offline: !navigator.onLine, syncing: false, queue: [] as Pending[], message: '' }
export const offlineState = () => state
export function subscribe(f: () => void) {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}
function update(fields: Partial<typeof state>) {
  state = { ...state, ...fields }
  listeners.forEach((f) => f())
}
function database() {
  return (db ??= new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open('familyquest-local-v1', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('copies')
      req.result.createObjectStore('actions', { keyPath: 'seq', autoIncrement: true }).createIndex('user', 'user')
    }
    req.onsuccess = () => ok(req.result)
    req.onerror = () => fail(req.error)
  }))
}
async function store<T>(table: string, operation: (s: IDBObjectStore) => IDBRequest<T>, write = false) {
  const connection = await database()
  return new Promise<T>((ok, fail) => {
    const tx = connection.transaction(table, write ? 'readwrite' : 'readonly')
    const req = operation(tx.objectStore(table))
    tx.oncomplete = () => ok(req.result)
    tx.onabort = () => fail(tx.error)
  })
}
const jobs = (uid: string) => store<Pending[]>('actions', (s) => s.index('user').getAll(uid))
const cacheKey = (uid: string, method: string, a: Fields) => uid + ':' + method + ':' + JSON.stringify(a)
const copy = (uid: string, method: string, a: Fields = {}) =>
  store('copies', (s) => s.get(cacheKey(uid, method, a)))
const refresh = () => client?.invalidateQueries()
export async function prepareOffline() {
  const uid = user
  if (!uid || state.offline || !navigator.onLine) throw Error('Для обновления копии нужна сеть')
  const calls: [string, Fields][] = [
    ['life_state', { p_span: 7 }],
    ['family_board', {}],
    ['task_hub', {}],
    ['focus_state', {}],
    ['family_task_assignees', {}],
    ['shopping_media', { p_board: false }],
    ['shopping_media', { p_board: true }],
  ]
  const data = await Promise.all(calls.map(([method, args]) => offlineRpc(method, args)))
  if (uid !== user || state.offline) throw Error('Соединение прервано')
  const saved = await Promise.all(calls.map(([method, args]) => copy(uid, method, args)))
  if (saved.some((value) => value == null)) throw Error('Не удалось обновить копию. Проверь память устройства')
  return data[2]?.tasks?.length ?? 0
}
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('familyquest-actions')
async function reload(uid: string, broadcast = false) {
  const queue = await jobs(uid)
  if (uid !== user) return
  update({ queue })
  if (broadcast) channel?.postMessage('changed')
}
if (channel)
  channel.onmessage = () => {
    if (user)
      void reload(user)
        .then(refresh)
        .catch(() => {})
  }
export async function clearCopies(uid: string) {
  const keys = await store('copies', (s) => s.getAllKeys(IDBKeyRange.bound(uid + ':', uid + ':\uffff')))
  await Promise.all(keys.map((key) => store('copies', (s) => s.delete(key), true)))
}
export function identify(uid: string, q: QueryClient) {
  client = q
  if (user === uid) return
  const old = user
  user = uid
  member = ''
  name = ''
  update({ queue: [], offline: !navigator.onLine, syncing: false, message: '' })
  if (old) void clearCopies(old).catch(() => {})
  if (uid)
    void reload(uid)
      .then(() => synchronize())
      .catch(() => update({ message: 'Нет доступа к памяти устройства. Автономное сохранение отключено.' }))
}
export async function beforeLogout() {
  if (!user) return true
  if (!navigator.onLine) {
    update({ message: 'Для выхода подключись к интернету.' })
    return false
  }
  if (
    (await jobs(user).catch(() => [])).length &&
    !confirm('Остались изменения. Они отправятся только после следующего входа в этот профиль. Выйти?')
  )
    return false
  await clearCopies(user).catch(() => {})
  return true
}

function unavailable(status: number) {
  return status === 0 || status === 408 || status === 429 || status >= 500
}
const envelope = (j: Pending) => ({ p_member: j.member, p_request: j.key, p_method: j.method, p_args: j.args })
const raw = (j: Pending) => supabase.rpc('sync_action', envelope(j))
function localResult(j: Pending) {
  if ('localClock' in j.args) return { revision: j.args.p_revision + 1, timer: j.args.localClock, now: Date.now() }
  if (j.method === 'hub_create' || j.method === 'create_timed_family_task') return j.args.p_id
  return { id: target(j), status: 'queued', coins: 0, xp: 0 }
}
async function action(method: string, args: Fields, uid: string) {
  if (!member || uid !== user) throw Error('Сначала открой профиль с подключением к сети')
  const a = { ...args }
  const id = a.p_id ?? a.p_task ?? a.p_item
  const ref =
    method === 'shopping_media'
      ? a.p_version
      : method === 'task_voice'
        ? a.p_entry
        : method === 'hub_detail' && ['remove', 'toggle'].includes(a.p_op)
          ? a.p_value
          : null
  if (typeof ref === 'string' && ref.startsWith('local:')) {
    a.localRef = ref.slice(6)
    delete a.p_entry
    delete a.p_version
    delete a.p_value
  }
  const row: Pending = {
    key: crypto.randomUUID(),
    user: uid,
    member,
    method,
    args: a,
    time: Date.now(),
    label: labels[method],
  }
  const pending = await jobs(uid).catch(() => [])
  const taskName = (await copy(uid, 'task_hub').catch(() => null))?.tasks?.find((x: Fields) => x.id === id)?.title
  const title = a.p_title ?? a.p_data?.title ?? taskName
  if (title) row.label += ' · ' + String(title).slice(0, 80)
  if (uid !== user) throw Error('Профиль изменился')
  if (pending.some((j) => target(j) === id && j.error)) throw Error('Сначала проверь конфликт в очереди')
  const online = navigator.onLine && !state.offline && !pending.length
  if (!online && method === 'life_change' && a.p_op === 'start') a.started = row.time
  if (!online && (method === 'change_focus' || method === 'hub_start')) {
    const snapshot = await copy(uid, 'focus_state')
    if (!snapshot) throw Error('Сначала загрузи таймер с сервера')
    const { timer, revision } = localView('focus_state', {}, snapshot, pending, name)
    if (revision !== a.p_revision) throw Error('Таймер изменился')
    const now = Date.now()
    const remaining = timer?.paused ?? Math.max(0, Math.ceil(((timer?.until ?? 0) - now) / 1000))
    switch (a.p_action ?? 'start') {
      case 'stop':
        a.localClock = null
        break
      case 'import_paused':
        a.localClock = { id, paused: a.p_seconds }
        break
      case 'pause':
        if (!remaining) throw Error('Время истекло')
        a.localClock = { id, paused: remaining }
        break
      case 'resume':
        a.localClock = { id, until: now + remaining * 1000 }
        break
      case 'extend':
        a.localClock = timer?.paused
          ? { id, paused: remaining + a.p_seconds }
          : { id, until: now + (remaining + a.p_seconds) * 1000 }
        break
      default:
        a.localClock = { id, until: now + a.p_seconds * 1000 }
    }
  }
  if (!online && method === 'hub_detail' && a.p_op === 'toggle') {
    const args = { p_id: id }
    const rows = localView('hub_detail', args, (await copy(uid, 'hub_detail', args)) ?? [], pending, name)
    const step = rows.find((x: Fields) => String(x.id) === String(ref))
    if (!step) throw Error('Сначала загрузи шаги задания')
    a.expected = !!step.checked
  }
  if (!online && ['complete_assignment', 'update_timed_task_details'].includes(method)) {
    const base = await copy(uid, 'task_hub')
    const t = base && localView('task_hub', {}, base, pending, name).tasks.find((x: Fields) => x.id === id)
    if (!t) throw Error('Для изменения открой дело с подключением к сети')
    a.expected =
      method === 'complete_assignment'
        ? { title: t.title, status: t.status }
        : {
            title: t.title,
            description: t.description,
            assignee_id: t.assignee_id,
            status: t.status,
            due_date: t.due_date,
            duration_minutes: t.duration_minutes,
          }
  }
  if (online) {
    const result = await raw(row)
    if (!result.error) return result.data
    if (!unavailable(result.status)) throw Error(result.error.message)
    update({ offline: true })
  }
  if (uid !== user) throw Error('Профиль изменился')
  try {
    await store('actions', (s) => s.add(row), true)
    await reload(uid, true)
  } catch {
    throw Error('Не удалось записать на устройство. Проверь свободное место')
  }
  if (navigator.onLine) setTimeout(() => void synchronize(), 500)
  return localResult(row)
}

export async function offlineRpc(method: string, args: Fields = {}): Promise<any> {
  const uid = user
  if (uid && queueable(method, args)) return action(method, args, uid)
  const read = snapshot(method, args)
  const key = cacheKey(uid, method, args)
  const local =
    (typeof args.p_entry === 'string' && args.p_entry.startsWith('local:')) ||
    (typeof args.p_version === 'string' && args.p_version.startsWith('local:'))
  let data: any,
    remote = false
  if ((!uid || !state.offline) && navigator.onLine && !local) {
    const result = await supabase.rpc(method, args)
    if (uid !== user && uid) throw Error('Профиль изменился')
    if (result.error) {
      if (!uid || !read || !unavailable(result.status)) {
        if (read && uid && !unavailable(result.status))
          await store('copies', (s) => s.delete(key), true).catch(() => {})
        throw Error(result.error.message)
      }
      update({ offline: true })
    } else {
      data = result.data
      if (!uid || !read) return data
      remote = true
      await store('copies', (s) => s.put(data, key), true).catch(() =>
        update({ message: 'Не удалось обновить копию на устройстве' }),
      )
    }
  }
  if (!remote) {
    if (read) data = await copy(uid, method, args)
    if (method === 'life_state' && data) data.now = new Date().toISOString()
    if (data === undefined) {
      if (method === 'hub_detail' || method === 'family_board') data = []
      else if (method === 'shopping_media' && !args.p_op) data = {}
      else if (method === 'life_state' && member)
        data = {
          items: [],
          members: [{ id: member, name, done: 0, minutes: 0 }],
          day: (await copy(uid, 'my_profile'))?.today,
          now: new Date().toISOString(),
        }
      else if (!local)
        throw Error(read ? 'Открой раздел при подключении к сети' : 'Для этого действия нужен интернет')
    }
  }
  if (uid !== user) throw Error('Профиль изменился')
  if (method === 'my_profile' && data) {
    member = data.id
    name = data.display_name
  }
  if (data === null) return data
  const blocked = new Set(state.queue.filter((j) => j.error).map(target))
  const queue = state.queue.filter((j) => j.member === member && !blocked.has(target(j)))
  if (!remote && method === 'focus_state' && data) data.now = Date.now()
  return queue.length ? localView(method, args, data, queue, name) : data
}
export async function resolvePending(job: Pending, discard: boolean) {
  if (job.user !== user || state.syncing) return
  if (discard) {
    if (!confirm('Убрать все неотправленные изменения этой записи с устройства?')) return
    for (const j of state.queue.filter((x) => target(x) === target(job)))
      await store('actions', (s) => s.delete(j.seq!), true)
  } else await store('actions', (s) => s.put({ ...job, error: undefined }), true)
  await reload(user, true)
  void refresh()
  void synchronize()
}

export async function synchronize() {
  if (!user || !navigator.onLine || state.syncing) return
  const uid = user
  if (
    !state.offline &&
    !state.queue.some((j) => !j.error && !state.queue.some((x) => x.error && target(x) === target(j)))
  )
    return
  update({ syncing: true })
  let confirmed = 0,
    recovered = false
  try {
    const profile = await supabase.rpc('my_profile')
    if (user !== uid) return
    if (profile.error || !profile.data?.id) {
      update({
        offline: true,
        message: profile.error && unavailable(profile.status) ? '' : 'Войди повторно для синхронизации',
      })
      return
    }
    if (member && member !== profile.data.id) {
      update({ message: 'Профиль изменился. Войди снова.' })
      return
    }
    member = profile.data.id
    name = profile.data.display_name
    recovered = state.offline
    update({ offline: false, message: '' })
    const blocked = new Set<string>()
    const journals = new Set<string>()
    for (const j of await jobs(uid)) {
      if (uid !== user || !navigator.onLine) break
      if (j.error || blocked.has(target(j))) {
        blocked.add(target(j))
        continue
      }
      if (j.member !== member) {
        update({ message: 'В очереди есть действия другого профиля' })
        continue
      }
      const res = await raw(j)
      if (user !== uid) return
      if (res.error) {
        if (unavailable(res.status) || res.status === 401) {
          update({ offline: true })
          break
        }
        blocked.add(target(j))
        await store('actions', (s) => s.put({ ...j, error: res.error.message }), true)
      } else {
        await store('actions', (s) => s.delete(j.seq!), true)
        if (['task_voice', 'hub_detail'].includes(j.method)) journals.add(target(j))
        confirmed++
      }
    }
    await reload(uid, true)
    if (uid === user && confirmed && !state.offline) {
      await Promise.allSettled([
        prepareOffline(),
        ...Array.from(journals, (id) => offlineRpc('hub_detail', { p_id: id })),
      ])
    }
  } catch {
    if (user === uid) update({ offline: true })
  } finally {
    if (uid === user) {
      update({ syncing: false })
      if (confirmed || recovered || state.queue.some((j) => j.error)) void refresh()
    }
  }
}
window.addEventListener('offline', () => update({ offline: true }))
window.addEventListener('online', () => void synchronize())
window.addEventListener('focus', () => void synchronize())
setInterval(() => {
  if (!document.hidden) void synchronize()
}, 12000)
