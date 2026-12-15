// Локальная проекция строится заново поверх последнего ответа сервера.
export type Fields = Record<string, any>
export type Pending = {
  seq?: number
  user: string
  member: string
  key: string
  method: string
  args: Fields
  time: number
  error?: string
  label: string
}
export const target = (j: Pending) => j.args.p_id ?? j.args.p_task ?? j.args.p_item ?? j.key
export const queueable = (method: string, a: Fields) => {
  switch (method) {
    case 'life_change':
      return [
        'create',
        'edit',
        'state',
        'take',
        'step',
        'undo',
        'join',
        'close',
        'vote',
        'advance',
        'start',
      ].includes(a.p_op)
    case 'task_voice':
      return ['send', 'remove'].includes(a.p_op)
    case 'shopping_media':
      return ['save', 'remove'].includes(a.p_op)
    case 'hub_detail':
      return !!a.p_op && a.p_op !== 'read'
    default:
      return [
        'hub_start',
        'change_focus',
        'complete_assignment',
        'claim_assignment',
        'release_assignment',
        'add_board_item',
        'change_board_item',
        'hub_create',
        'create_timed_family_task',
        'update_timed_task_details',
        'change_team_participation',
      ].includes(method)
  }
}
export function localView(method: string, args: Fields, base: any, jobs: Pending[], name: string) {
  let data = structuredClone(base)
  for (const j of jobs) {
    const a = j.args,
      id = target(j),
      me = j.member,
      stamp = new Date(j.time).toISOString(),
      op = a.p_op
    const local = 'local:' + j.key
    if (method === 'focus_state') {
      if ('localClock' in a) {
        data.timer = a.localClock
        data.revision = a.p_revision + 1
      } else if (['complete_assignment', 'release_assignment'].includes(j.method) && data.timer?.id === id) {
        data.revision++
        data.timer = null
      }
      data.now = Date.now()
    }
    if (method === 'life_state' && j.method === 'life_change') {
      const p = a.p_data
      if (op === 'create') {
        const multi = ['mission', 'project'].includes(p.kind)
        if (!data.items.some((x: Fields) => x.id === id))
          data.items.unshift({
            id,
            author: me,
            ...p,
            note: p.note ?? '',
            state: 'open',
            revision: 0,
            stamp,
            details: {
              votes: [],
              members: multi ? [me] : [],
              value: p.value,
              extra: p.extra,
              minutes: p.minutes,
              steps: multi
                ? p.note
                    .split('\n')
                    .filter((s: string) => s.trim())
                    .map((text: string) => ({ text }))
                : undefined,
            },
          })
      } else {
        const row = data.items.find((x: Fields) => x.id === id)
        if (!row || row.revision !== a.p_rev) continue
        row.revision++
        row.stamp = stamp
        const d = row.details
        if (op === 'state') row.state = p.state
        if (op === 'start') {
          row.state = 'running'
          row.deadline = new Date(j.time + (d.minutes || 15) * 60000).toISOString()
        }
        if (op === 'edit') {
          row.title = p.title
          row.note = p.note
        }
        if (op === 'close') row.state = 'closed'
        if (op === 'vote')
          d.votes = d.votes.includes(me) ? d.votes.filter((x: string) => x !== me) : [...d.votes, me]
        if (op === 'join') d.members.push(me)
        if (op === 'advance') d.level = (d.level ?? 0) + 1
        if (op === 'take' && row.kind === 'list') row.target = me
        const step = d.steps?.[p.index]
        if (step) {
          if (op === 'take' || op === 'step') step.who = me
          if (op === 'undo') delete step.done
          if (op === 'step') step.done = true
          if (d.steps.every((x: Fields) => x.done)) row.state = 'done'
        }
      }
    }
    if (method === 'family_board') {
      if (j.method === 'add_board_item' && !data.some((x: Fields) => x.id === id))
        data.unshift({
          id,
          kind: a.p_kind,
          title: a.p_title,
          author: name,
          editable: true,
          created_at: stamp,
          options: a.p_options.map((label: string) => ({ label, votes: 0 })),
        })
      if (j.method === 'change_board_item') {
        const row = data.find((x: Fields) => x.id === id)
        if (!row) continue
        switch (a.p_action) {
          case 'archive':
            data = data.filter((x: Fields) => x.id !== id)
            break
          case 'buy':
          case 'restore':
            row.done = a.p_action === 'buy'
            break
          case 'pin':
          case 'unpin':
            row.pinned = a.p_action === 'pin'
            break
          case 'close':
            row.expired = true
            break
          case 'vote':
            if (row.mine) row.options[row.mine - 1].votes--
            row.mine = a.p_choice
            row.options[row.mine - 1].votes++
        }
      }
    }
    if (method === 'shopping_media' && j.method === method && args.p_board === a.p_board) {
      if (!args.p_op) {
        if (op === 'remove') delete data[id]
        else data[id] = local
      } else if (args.p_item === id && op === 'save') data = a.p_data
    }
    if (method === 'task_voice' && j.method === method && args.p_entry === local && args.p_task === id)
      data = a.p_data
    if (method === 'hub_detail' && args.p_id === id && ['hub_detail', 'task_voice'].includes(j.method)) {
      const ref = a.localRef ? 'local:' + a.localRef : String(a.p_value ?? a.p_entry)
      if (op === 'remove') data = data.filter((x: Fields) => String(x.id) !== ref)
      else if (op === 'toggle') {
        const x = data.find((x: Fields) => String(x.id) === ref)
        if (x) x.checked = !x.checked
      } else if (op !== 'effect')
        data.unshift({
          id: local,
          kind: op === 'send' ? 'Голос' : op,
          body: op === 'send' ? String(Math.ceil((a.p_data.length * 0.75) / 32000)) : a.p_value,
          own: true,
          checked: false,
          name,
          stamp,
        })
    }
    if (method === 'my_together_tasks') {
      if (
        ['hub_create', 'create_timed_family_task'].includes(j.method) &&
        a.p_mode === 'together' &&
        !data.some((x: Fields) => x.id === id)
      )
        data.unshift({
          id,
          title: a.p_title,
          category: a.p_category,
          task_image: a.p_image,
          status: 'pending',
          participants: [],
          weight: 0,
          due_date: a.p_date,
          duration_minutes: a.p_duration,
        })
      const team = data.find((x: Fields) => x.id === id)
      if (team && j.method === 'change_team_participation') {
        const person = team.participants.find((x: Fields) => x.id === me)
        if (a.p_action === 'join' && !person) team.participants.push({ id: me, name, finished: false })
        if (a.p_action === 'finish' && person) person.finished = true
        if (a.p_action === 'leave') team.participants = team.participants.filter((x: Fields) => x.id !== me)
      }
    }
    if (['task_hub', 'my_today', 'my_planned_tasks'].includes(method)) {
      const rows: Fields[] = method === 'task_hub' ? data.tasks : data
      const t = rows.find((x) => x.id === id)
      if ('localClock' in a)
        for (const row of rows) {
          row.focus = null
          row.paused = null
          row.until_at = null
          if (row.id === a.localClock?.id) {
            row.focus = a.localClock.paused ? 'paused' : a.localClock.until > Date.now() ? 'working' : 'expired'
            row.paused = a.localClock.paused
            if (!row.paused) row.until_at = new Date(a.localClock.until).toISOString()
          }
        }
      if (['hub_create', 'create_timed_family_task', 'update_timed_task_details'].includes(j.method)) {
        const fields = {
          title: a.p_title,
          description: a.p_description,
          due_date: a.p_date,
          category: a.p_category,
          task_image: a.p_image,
          duration_minutes: a.p_duration,
          assignee_id: a.p_assignee,
          mine: a.p_assignee === me,
          in_pool: !a.p_assignee && a.p_mode !== 'together',
        }
        if (j.method === 'update_timed_task_details') {
          if (t) Object.assign(t, fields)
        } else if (!t && method === 'task_hub')
          rows.unshift({
            ...fields,
            id,
            author: name,
            created_by: me,
            created_at: stamp,
            source: 'manual',
            approval: 'review',
            status: 'pending',
            kind: 'quest',
            weight: 0,
            personal_work_mode: a.p_mode,
            home_effect: a.p_effect,
            can_edit: true,
          })
      }
      if (t) {
        if (j.method === 'complete_assignment') {
          t.status = 'submitted'
          t.offline = true
          t.focus = null
        }
        if (['claim_assignment', 'hub_start', 'release_assignment'].includes(j.method)) {
          t.mine = j.method !== 'release_assignment'
          t.in_pool = !t.mine
          t.assignee_id = t.mine ? me : null
          t.assignee_name = t.mine ? name : null
        }
        if (j.method === 'hub_detail' && op === 'effect') t.home_effect = a.p_value
      }
    }
  }
  return data
}
