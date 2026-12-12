import { useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { prettyError, rpc } from '../lib/api'
import { useAction } from '../lib/queries'
import type { Profile } from '../lib/types'
import { Button, Card, Spinner } from '../components/ui'
import './mail.css'

const designs = {
  sun: ['Солнце','Хорошего дня!','Пусть сегодня у тебя всё получится!'],
  bloom: ['Цветы','Спасибо!','Спасибо за помощь! Мне было очень приятно.'],
  night: ['Звёзды','Поздравляю!','Я горжусь тобой! Давай отпразднуем вместе.'],
}
type Style = keyof typeof designs
type Letter = {
  id:string; outgoing:boolean; name:string; style:Style; opens:string; sent:string
  opened:string|null; ready:boolean; message:string|null
}
type Mailbox = { today:string; people:{id:string;name:string}[]; letters:Letter[] }
const date = (day:string)=>day.split('-').reverse().join('.')
const field = 'mt-1 block min-w-0 w-full max-w-full rounded-xl bg-ink-950 p-3 text-base'

function Wrap({style,opened}:{style:Style;opened:boolean}) {
  return <div className="mail-art" data-paper={style} data-open={opened} aria-hidden="true">
    <svg viewBox="0 0 300 122" width="300" height="122">
      <path d="M0 94Q44 67 106 88T211 79Q256 62 300 82V122H0Z" fill="#ffffff1c"/>
      <path d="M0 105Q70 78 151 100T300 89V122H0Z" fill="#04173133"/>
      {[28,70,223,262].map((x,i)=><g key={x} transform={'translate('+x+' '+(i%2?34:67)+')'}>
        {style==='bloom'? <g fill="#ffb5bb">{[0,72,144,216,288].map(r=><ellipse key={r} cy="-7" rx="4" ry="7" transform={'rotate('+r+')'}/>)}<circle r="4" fill="#ffe89c"/></g> :
        style==='sun'? <g stroke="#ffe890" strokeWidth="2"><circle r="6" fill="#ffe890"/>{[0,45,90,135].map(r=><path key={r} d="M0 -10v-4M0 10v4" transform={'rotate('+r+')'}/>)}</g> :
        <path d="M0-13Q2 0 12 0Q2 2 0 13Q-2 2-12 0Q-2-2 0-13" fill="#ffefc4"/>}
      </g>)}
      <ellipse cx="150" cy="106" rx="63" ry="7" fill="#06172740"/>
      <rect x="108" y="52" width="84" height="54" rx="7" fill="currentColor"/>
      <path d="M108 60h84v9h-84z" fill="#48254142"/>
      <path d="M143 55h14v51h-14z" fill="#ffe8a3"/>
      <g className="mail-heart"><path d="M150 76C112 52 140 38 150 51C161 38 188 52 150 76" fill="#fff1d2"/></g>
      <g className="mail-lid">
        <path d="M150 46C106 14 112 56 150 46C190 13 191 53 150 46" fill="none" stroke="#ffe8a3" strokeWidth="6"/>
        <rect x="101" y="44" width="98" height="18" rx="5" fill="currentColor"/>
        <rect x="101" y="44" width="98" height="18" rx="5" fill="#fff2"/>
        <path d="M141 44h18v18h-18z" fill="#ffe8a3"/>
      </g>
    </svg>
  </div>
}

export default function Mail() {
  const me = useOutletContext<Profile>()
  const [tab,choose] = useState('Входящие')
  const [to,address] = useState('')
  const [style,design] = useState<Style>('sun')
  const [message,write] = useState('')
  const [day,schedule] = useState('')
  const [notice,report] = useState('')
  const [fresh,setFresh] = useState('')
  const request = useRef({key:'',id:''})
  const box = useQuery({queryKey:['mail',me.id],queryFn:()=>rpc<Mailbox>('my_mail'),refetchInterval:30000})
  const send = useAction((params:Record<string,unknown>)=>rpc<void>('send_letter',params))
  const unpack = useAction((id:string)=>rpc<void>('open_letter',{p_id:id}))
  const data = box.data
  const limit = data ? new Date(Date.parse(data.today)+365*86400000).toISOString().slice(0,10) : ''
  const person = data?.people.find(p=>p.id===to)
  const list = data?.letters.filter(l=>l.outgoing===(tab==='Отправленные')) ?? []
  const unread = data?.letters.filter(l=>!l.outgoing && l.ready && !l.opened).length
  function submit() {
    if (!person || !message.trim() || send.isPending) return
    const params = {p_to:to,p_style:style,p_message:message.trim(),p_opens:day||null}
    const key = JSON.stringify(params)
    if (!window.confirm('Отправить открытку? Получатель — '+person.name+'. Открытие — '+(day?date(day):'сразу')+'. Отозвать письмо нельзя.')) return
    if (request.current.key!==key) request.current={key,id:crypto.randomUUID()}
    send.mutate({...params,p_id:request.current.id},{onSuccess:()=>{
      request.current.key=''
      report('Отправлено · '+person.name)
      write(''); schedule(''); address(''); choose('Отправленные')
    }})
  }
  return <section className="space-y-4">
    <Link to="/board" className="inline-flex min-h-11 items-center text-accent">← Семья</Link>
    <h1 className="text-2xl font-bold">Семейная почта</h1>
    <div className="flex flex-wrap gap-2">
      {['Входящие','Отправленные','Написать'].map(name=><button key={name}
        aria-pressed={tab===name} disabled={send.isPending}
        className="min-h-11 grow rounded-xl bg-white/10 px-2 text-sm aria-pressed:bg-accent aria-pressed:text-ink-950"
        onClick={()=>{choose(name);report('');setFresh('')}}>{name}{name==='Входящие' && unread?' · '+unread:''}</button>)}
    </div>
    {notice && <p role="status" className="text-teal-200">{notice}</p>}
    {box.isLoading && <Spinner/>}
    {box.isError && <Button onClick={()=>void box.refetch()}>Загрузить почту ещё раз</Button>}
    {data && tab==='Написать' && <Card>
      {!data.people.length ? <p>Письмо можно отправить, когда другой член семьи войдёт в свой профиль.</p> :
      <fieldset disabled={send.isPending} className="min-w-0 space-y-3 text-sm">
        <label className="block">Кому<select aria-label="Кому" className={field} value={to} onChange={e=>address(e.target.value)}>
          <option value="">Выбери получателя</option>
          {data.people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <Wrap style={style} opened={false}/>
        <div className="flex gap-2">
          {Object.entries(designs).map(([id,[label]])=><button key={id} className="min-h-11 grow rounded-xl border border-white/10 aria-pressed:border-accent aria-pressed:text-accent"
            aria-pressed={id===style} onClick={()=>design(id as Style)}>{label}</button>)}
        </div>
        <label className="block">Пожелание<textarea className={field} rows={3} maxLength={600} placeholder={designs[style][2]} value={message} onChange={e=>write(e.target.value)}/></label>
        <div className="flex items-center justify-between"><button className="min-h-11 text-accent" disabled={!!message.trim()} onClick={()=>write(designs[style][2])}>Вставить пример</button><span>{message.length}/600</span></div>
        <label className="block">Дата открытия<input type="date" className={field} min={data.today} max={limit} value={day} onChange={e=>schedule(e.target.value)}/></label>
        <p className="text-mist-300">Без даты можно открыть сразу. Выбери дату на год вперёд или ближе. Коробка появится сразу, текст — с полуночи выбранного дня по времени семьи. Монеты не списываются.</p>
        <Button className="w-full" disabled={!person||!message.trim()||!!day&&(day<data.today||day>limit)} onClick={submit}>Отправить открытку</Button>
        {send.isError && <p role="alert">{prettyError(send.error)}</p>}
      </fieldset>}
    </Card>}
    {data && tab!=='Написать' && <>
      {!list.length && <Card>Здесь появятся {tab==='Входящие'?'открытки от семьи':'отправленные открытки'}. Выбери «Написать», чтобы сделать сюрприз.</Card>}
      {unpack.isError && <p role="alert">{prettyError(unpack.error)}</p>}
      {list.map(l=><Card key={l.id} className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-1">
          <h2 className="break-all font-semibold">{l.outgoing?'Кому':'От кого'} · {l.name}</h2>
          <span className="text-xs text-mist-300">{new Date(l.sent).toLocaleDateString('ru-RU',{timeZone:me.family.timezone})}</span>
        </div>
        <div className={fresh===l.id?'unwrapping':''}><Wrap style={l.style} opened={!!l.opened}/></div>
        {l.message && <div className="space-y-1"><h3 className="font-bold text-amber-200">{designs[l.style][1]}</h3>
          <p className="whitespace-pre-wrap break-words">{l.message}</p></div>}
        {l.ready && !l.outgoing && !l.opened ? <Button className="w-full" disabled={unpack.isPending || box.isFetching}
          onClick={()=>unpack.mutate(l.id,{onSuccess:()=>setFresh(l.id)})}>Распаковать</Button> :
          <p className="text-sm text-mist-300">{l.opened?'Открыто · '+new Date(l.opened).toLocaleDateString('ru-RU',{timeZone:me.family.timezone}):l.ready?'Ждёт открытия':'Откроется '+date(l.opens)}</p>}
      </Card>)}
    </>}
  </section>
}
