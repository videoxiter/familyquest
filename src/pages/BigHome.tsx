import type {Shared} from './HouseClock'
import {WorkshopPanel} from './WorkshopPanel'
import {LandPanel} from './LandPanel'
import type {Land} from '../lib/land'
import {commands} from '../lib/homeClock'
import {reachable} from './homeExplore'
import {useLayoutEditor} from './LayoutEditor'
import type {Layouts} from '../lib/homeLayout'
import {HomeLifePanel} from './HomeLifePanel'
import type {LifeInfo} from './homeScene'
import {activities} from '../lib/homeWorld'
import {Link,useLocation} from 'react-router-dom'
import {useEffect,useRef,useState} from 'react'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import {Button,Spinner} from '../components/ui'
import {rpc} from '../lib/api'
import {upgrades,changes,type Effect,crops,defaultBed,favorite,ingredients,recipes,rooms,season,seasons,type Bedding,type Call,type Dish,type Home,type Part} from '../lib/homeWorld'
import type {RoomState} from './LivingRoom'
import {HomeGames} from './HomeGames'
import type {mountHome} from './homeScene'

export type Decor={layouts:Layouts;editing:number;home:Home;season:number;weather:boolean;beds:Bedding[]}
const furniture={
  bed:['Каркас','Дерево','Облако','Океан'],blanket:['Одеяло','Малина','Мята','Сирень'],
  pillow:['Подушка','Сливки','Лагуна','Лимон'],lamp:['Ночник','Золотой','Мятный','Розовый'],
  toy:['Плюшевый друг','Медовый мишка','Розовый мишка','Без игрушки']
}
const stories=[
  ['Потерянная звезда','За окном погасла маленькая звезда. Искра взяла фонарик и позвала друзей.','На крыше друзья нашли пять огоньков. Каждый загадал по доброму желанию.','Огоньки поднялись над домом. Звезда засияла снова, и все уснули.'],
  ['Сон о саде','В саду проросло удивительное семечко. Внутри спала крошечная радуга.','Каждый зверёк принёс каплю росы. Радуга проснулась и закружилась над грядкой.','Утром на каждом листике осталась цветная капля. Друзья решили посадить ещё одно чудо.']
]
type Request={action:string;value?:string;parts?:Part[]}
function getBed(key:string):Bedding{
  const result={...defaultBed}
  try{
    const stored=JSON.parse(localStorage.getItem(key)??'{}')
    for(const k of Object.keys(result) as (keyof Bedding)[])if([0,1,2].includes(stored[k]))result[k]=stored[k]
  }catch{ /* Используем исходный комплект. */ }
  return result
}
function House({state,id,home,enter,bonds,shared}:{shared?:Shared;bonds:Record<string,number>;state:RoomState;id:string;home:Home;enter:()=>void}){
  const location=useLocation()
  const [life,updateLife]=useState<LifeInfo>()
  const [watch,watchMode]=useState(-1)
  function show(){el.current?.scrollIntoView({block:'center',behavior:'instant'})}
  function follow(n:number){watchMode(n);scene.current?.observe(n)}
  const [caption,describe]=useState('')
  const replay=useRef<Effect|null>(null)
  const opened=useRef(false)
  const el=useRef<HTMLCanvasElement>(null)
  const scene=useRef<ReturnType<typeof mountHome>|null>(null)
  const [failed,fail]=useState(false),[ready,loaded]=useState(false)
  const [paused,pause]=useState(false),[zone,focus]=useState(()=>{
    const n=Number(new URLSearchParams(location.search).get('zone'))
    return Number.isInteger(n)&&n>=0&&n<rooms.length&&(n!==7||home.greenhouse)?n:0
  }),[pet,choose]=useState(0)
  const [tasks,tell]=useState<string[]>([])
  const [preview,setSeason]=useState(-1),[weather,rain]=useState(true)
  const landQuery=useQuery({queryKey:['land',id],enabled:!!shared,queryFn:()=>rpc<Land>('living_land'),refetchInterval:10000,retry:false,gcTime:0})
  const land=shared?landQuery.data:undefined
  const current=land?.sky.season??season(home.day),time=preview===-1?current:preview
  const effects=home.effects??{}
  const visible=(Object.keys(effects) as Effect[]).filter(k=>changes[k]&&(!zone||changes[k][0]===zone))
  const actors=[{name:'Искра',kind:'fox' as const,token:'fox'},...state.guests]
  const bedKey=(i:number)=>'fq-bed:'+id+':'+(actors[i].token||actors[i].kind)
  const [beds,dress]=useState(()=>actors.map((_,i)=>getBed(bedKey(i))))
  const [notice,notify]=useState('')
  const [dish,recipe]=useState<Dish>('cookie'),[parts,mix]=useState<Part[]>([])
  const [story,read]=useState(0),[chapter,turn]=useState(0)
  const [counter,tick]=useState(home.seconds)
  const client=useQueryClient()
  const key=['big-house',id]
  const action=useMutation({
    mutationFn:(r:Request)=>rpc<Home>('family_home',{p_action:r.action,p_value:r.value??null,p_revision:home.revision,p_parts:r.parts??null}),
    onMutate:async()=>{notify('');await client.cancelQueries({queryKey:key})},
    onSuccess:async(next,r)=>{
      await client.cancelQueries({queryKey:key})
      client.setQueryData(key,next)
      if(r.action==='cook'){mix([]);call('У плиты',true)}
      else if(r.action==='dine')call('Ужин')
      else call('Садовник',true)
      notify(({cook:'Блюдо готово! Можно звать всех за стол.',dine:'Все за стол! Ужинов вместе · '+next.dinners,sow:'Семена в земле. Нужна вода.',water:'Полито! Через минуту созреет урожай.',collect:'Урожай в холодильнике!',pick:'Собрано для садового десерта.'} as Record<string,string>)[r.action])
    },
    onError:()=>{notify('Не удалось сохранить. Обновляем дом. Проверь грядку или блюдо и повтори.');void client.invalidateQueries({queryKey:key})}
  })
  useEffect(()=>{
    tick(home.seconds)
    if(!home.seconds)return
    const end=Date.now()+home.seconds*1000
    const timer=setInterval(()=>{
      const left=Math.max(0,Math.ceil((end-Date.now())/1000))
      tick(left)
      if(!left){clearInterval(timer);void client.invalidateQueries({queryKey:['big-house',id]})}
    },1000)
    return ()=>clearInterval(timer)
  },[home.seconds,id,client])
  const {layouts,editing,tap,controls}=useLayoutEditor(id,zone,Object.keys(state.house.items).map(Number),n=>{
    follow(-1);scene.current?.focus(n);focus(n);show()
  })
  const decor={layouts,editing,home,season:time,weather,beds}
  const fingerprint=JSON.stringify({...decor,home:{...home,seconds:home.seconds?1:home.seconds}})
  useEffect(()=>{
    let cancelled=false
    const canvas=el.current!
    const lost=()=>fail(true)
    canvas.addEventListener('webglcontextlost',lost)
    import('./homeScene').then(({mountHome})=>{
      if(cancelled)return
      scene.current=mountHome(canvas,state,decor,tell,n=>{watchMode(-1);focus(n)},describe,id,updateLife,bonds,(a,b)=>rpc<Record<string,number>>('room_bonds',{p_a:a,p_b:b}))
      loaded(true)
    }).catch(()=>{if(!cancelled)fail(true)})
    return ()=>{
      cancelled=true;scene.current?.dispose();scene.current=null
      canvas.removeEventListener('webglcontextlost',lost)
    }
  },[])
  useEffect(()=>{if(ready&&shared)scene.current?.broadcast(shared.sync)},[shared?.sync,ready])
  useEffect(()=>{if(ready)scene.current?.land(land,preview===-1)},[land,preview,ready])
  useEffect(()=>{scene.current?.friendship(bonds)},[bonds,ready])
  useEffect(()=>{if(ready)scene.current?.update(decor)},[fingerprint,ready])
  useEffect(()=>{
    if(!ready)return
    watchMode(-1);scene.current?.focus(zone);notify('')
    if(replay.current){
      scene.current?.replay(replay.current,pet);replay.current=null
    }
    if(!opened.current){
      opened.current=true
      if(location.state?.viewer===id&&location.state.before)scene.current?.start(location.state.before)
    }
  },[zone,ready])
  useEffect(()=>{scene.current?.pause(paused||!!editing)},[paused,ready,editing])
  function call(activity:string,one=false,target=zone){
    const command:Call={zone:target,activity,pet:one?pet:undefined}
    if(shared)shared.send(one?'call':'all',target,pet,Math.max(0,commands.indexOf(activity)))
    else scene.current?.call(command)
    if(el.current&&el.current.getBoundingClientRect().top<40)el.current.scrollIntoView({block:'center',behavior:'instant'})
  }
  function change(part:keyof Bedding,value:number){
    const next={...beds[pet],[part]:value}
    dress(beds.map((b,i)=>i===pet?next:b))
    try{localStorage.setItem(bedKey(pet),JSON.stringify(next));notify('Комплект сохранён на устройстве.')}
    catch{notify('Комплект действует до выхода. Браузер не разрешил сохранение.')}
  }
  const map=reachable(layouts,zone,Object.keys(state.house.items).map(Number))
  const [hint,explain]=useState('')
  useEffect(()=>explain(''),[zone,editing,life?.speech])
  function explore(pair:boolean){
    follow(-1)
    if(shared){shared.send(pair?'pair':'walk',zone,pet);show();return}
    if(scene.current?.explore(zone,pet,pair)){explain('');show()}
    else explain('Дождись конца прогулки. Для новой прогулки включи движение и сними паузу.')
  }
  const busy=action.isPending
  const selected=actors[pet]
  const career=new URLSearchParams(location.search).get('career')
  const need=recipes[dish].slice(1) as Part[]
  const canCook=parts.length===need.length&&need.every(v=>parts.includes(v))
  const status=zone===2?home.dish?'Готово · '+recipes[home.dish][0]:'Выберите рецепт':zone===6?'Урожай · '+home.harvest:rooms[zone]
  const field='min-h-11 max-w-full rounded-xl bg-slate-900 px-2 text-sm'
  if(failed)return <p role="alert">3D не загрузилось. Нажми «В обычный домик» для лёгкого режима.</p>
  return <section className="space-y-3">
    {!editing&&<>
      <Link className="inline-flex min-h-11 items-center text-accent" to={'/life?tab=room&zone='+zone}>Дела и порядок · {rooms[zone]} →</Link>
      <div className="flex flex-wrap gap-1">{rooms.map((title,i)=>
      <Button key={i} variant={zone===i?'primary':'soft'} aria-pressed={zone===i} disabled={i===7&&!home.greenhouse} onClick={()=>{follow(-1);scene.current?.skip();focus(i)}}>{title}{i===7&&!home.greenhouse?' · 15 дел':''}</Button>)}</div>
    <div className="flex flex-wrap gap-1">
      <Button variant={watch===-3?'primary':'soft'} disabled={!ready} onClick={()=>{follow(watch===-3?-1:-3);show()}}>Панорама</Button>
      <Button variant={watch===-2?'primary':'soft'} disabled={!ready} onClick={()=>{follow(watch===-2?-1:-2);show()}}>{watch===-2?'Закончить наблюдение':'Наблюдать'}</Button>
      <Button variant={watch>=0?'primary':'soft'} disabled={!ready} onClick={()=>{follow(watch>=0?-1:pet);show()}}>{watch>=0?'Отпустить камеру':'Следить · '+selected.name}</Button>
    </div>
    </>}
    {!ready&&<Spinner/>}
    <div className="relative">
    <canvas className="block aspect-[5/4] w-full rounded-2xl sm:aspect-[3/2]" role="img" aria-label="Два этажа семейного дома, двор и сад" ref={el}
      onClick={e=>{const b=e.currentTarget.getBoundingClientRect();const x=(e.clientX-b.left)*2/b.width-1,y=1-(e.clientY-b.top)*2/b.height
        if(editing)tap(scene.current?.cell(x,y)??-1)
        else scene.current?.tap(x,y)}}/>
    {!editing&&watch!==-4&&life?.speech&&!caption&&<div className={shared?.sync.events[0].plan?.nature?'mt-1 text-center text-sm text-amber-100':'pointer-events-none absolute inset-x-2 top-2 rounded-xl bg-slate-950/85 px-3 py-2 text-center text-sm text-amber-100'}>💬 {life.speech}</div>}
    {caption&&<button className="mt-1 w-full min-h-11 rounded-xl bg-slate-950/90 px-2 text-sm text-amber-100" onClick={()=>scene.current?.skip()}>
      {caption} · Пропустить ×</button>}
    </div>
    {ready&&controls}
    {!editing&&<>
    <div className="flex flex-wrap items-center justify-between gap-1">
      <strong className="text-amber-100">{watch===-4?'Участок за беседкой':status}</strong>
      <div className="flex flex-wrap gap-1">
        <Button variant="ghost" aria-label="Дом влево" onClick={()=>scene.current?.move(-.12,0)}>↶</Button>
        <Button variant="ghost" aria-label="Уменьшить дом" onClick={()=>scene.current?.move(0,-.15)}>−</Button>
        <Button variant="ghost" aria-label="Увеличить дом" onClick={()=>scene.current?.move(0,.15)}>+</Button>
        <Button variant="ghost" aria-label="Дом вправо" onClick={()=>scene.current?.move(.12,0)}>↷</Button>
        <Button variant="soft" onClick={()=>pause(!paused)}>{paused?'Продолжить':'Пауза'}</Button>
      </div>
    </div>
    <div className="grid gap-1 sm:grid-cols-2">{actors.map((a,i)=><Button key={i} variant={pet===i?'primary':'soft'} aria-pressed={pet===i} onClick={()=>{choose(i);if(watch>=0)follow(i)}}>
      {a.name} · {tasks[i]??'Заселяется'}</Button>)}</div>
    {!!layouts[zone]?.cells.length&&<section className="space-y-2 rounded-xl bg-teal-950/60 p-3 text-sm">
      <strong>Прогулки · {rooms[zone]}</strong>
      {map.walks.length?<><p>Доступно клеток · {map.walks.length}. Предметов рядом · {map.objects.length}. Днём питомцы гуляют сами.</p>
        <div className="flex flex-wrap gap-1">
          <Button variant="soft" disabled={!ready||paused} onClick={()=>explore(false)}>Исследовать · {selected.name}</Button>
          {actors.length>1&&<Button variant="soft" disabled={!ready||paused||!map.pairs.length} onClick={()=>explore(true)}>Играть вдвоём</Button>}
        </div>
        {!map.pairs.length&&<p>Для игры оставь две соседние клетки с проходом к ним.</p>}
        {hint&&<p role="status">{hint}</p>}</>:<p>{zone===5?'Освободи четвёртую клетку первого ряда у калитки.':'Оставь проход в первом ряду пристройки.'} По плитке тоже можно ходить.</p>}
    </section>}
    {zone>0&&<div className="flex flex-wrap gap-1">
        {career&&<Button disabled={!ready} onClick={()=>call(activities[zone],true)}>Показать занятие · {career.slice(0,24)}</Button>}
      <Button disabled={!ready} onClick={()=>call(activities[zone],true)}>Позвать · {selected.name}</Button>
      <Button variant="soft" onClick={()=>call(activities[zone])}>Собрать всех</Button>
    </div>}
    {!editing&&land&&<LandPanel land={land} id={id} timezone={state.zone} stock={home.harvest} photo={()=>scene.current?.photo()} visit={n=>{
      if(n===15)follow(-4)
      else {follow(-1);scene.current?.focus(n);focus(n)}
      show()
    }}/>}
    {shared&&landQuery.isError&&<p role="alert">Участок временно недоступен. <Button onClick={()=>void landQuery.refetch()}>Повторить</Button></p>}
    {!editing&&shared?.sync.events[0].plan?.workshop&&<WorkshopPanel work={shared.sync.events[0].plan.workshop} visit={(n,invite)=>{
      follow(-1);scene.current?.focus(n);focus(n);show()
      if(invite)shared.send('all',n,pet)
    }}/>}
    <HomeLifePanel shared={shared} actors={actors} pet={pet} life={life} scene={scene.current} done={home.done} zone={state.zone} focus={focus} show={show} follow={follow}/>
    {visible.length>0&&<section className="space-y-2 rounded-2xl border border-teal-200/20 bg-slate-950/30 p-3 text-sm">
      <h3 className="font-bold text-amber-100">Как дела меняют дом</h3>
      <div className="grid gap-1 sm:grid-cols-2">{visible.map(k=>{
        const [destination,title,before,after]=changes[k],v=effects[k]!
        return <button key={k} className="min-h-12 rounded-lg bg-white/5 px-3 py-2 text-left hover:bg-white/10" onClick={()=>{
          follow(-1)
          if(v.finished+v.review){
            if(zone===destination)scene.current?.replay(k,pet)
            else replay.current=k
          }else scene.current?.skip()
          focus(destination);el.current?.scrollIntoView({block:'center',behavior:'instant'})
        }}>
          <strong>{title} · {rooms[destination]} ↗</strong>
          {!!(v.finished+v.review)&&<span className="block text-xs text-teal-200">▶ Показать · {selected.name}</span>}
          <span className="block text-xs text-mist-300">{[v.todo?before+' · '+v.todo:'',v.finished+v.review?after+' · '+(v.finished+v.review):'',v.review?'На проверке · '+v.review:''].filter(Boolean).join(' / ')}</span>
        </button>
      })}</div>
      <p className="text-xs text-mist-300">Выбери зверька и нажми «Показать». Повтор не меняет задания. На паузе и без движения виден итог. После отправки на проверку предмет уже меняется. При возврате на доработку он вернётся в прежнее состояние. Для скрытых дел загораются огоньки.</p>
    </section>}
    <div className="space-y-3 rounded-2xl bg-teal-950/60 p-3 text-sm">
      {notice&&<p role="status" className="text-amber-100">{notice}</p>}
      {zone===0&&<>
        <p>Коснись комнаты или её названия, чтобы приблизиться. Повторное касание сцены вернёт весь дом. Выбери зверька и позови его. По пути он закончит текущий переход. Ночью все идут спать.</p>
        <p>Одобренные дела семьи · <strong>{home.done}</strong></p>
        <div className="flex flex-wrap gap-2">{['Гирлянда','Пианино','Оранжерея'].map((name,i)=>
          <span className="rounded-lg bg-white/10 p-2" key={name}>{[home.lights,home.piano,home.greenhouse][i]?'✓':'🔒'} {name} · {[3,8,15][i]}</span>)}</div>
        <div className="grid gap-2 sm:grid-cols-2">{upgrades.map(([goal,name,where])=>
          <div key={goal} className="rounded-xl bg-slate-950/30 p-2">
            <strong>{home.done>=goal?'✓ ':''}{name}</strong> {where}
            <progress aria-label={name} className="block h-2 w-full accent-amber-300" max={goal} value={Math.min(home.done,goal)}/>
            {home.done>=goal?'Открыто за '+goal+' дел':'Осталось дел · '+(goal-home.done)}
          </div>)}</div>
        <p>Питомцы гуляют на этом экране. Блюда и грядка общие. Монеты и угощения не расходуются.</p>
      </>}
      {zone===1&&<>
        <p>Здесь можно собраться у камина. Для объятий, парных трюков и расстановки мебели открой подробную гостиную.</p>
        <Button onClick={enter}>В гостиную с играми</Button>
      </>}
      {zone===2&&<>
        <p>Любимые блюда · {actors.map(a=>a.name+' — '+recipes[favorite[a.kind]][0].toLowerCase()).join(', ')}. Ужинов вместе · {home.dinners}</p>
        {home.dish?<Button disabled={busy} onClick={()=>action.mutate({action:'dine'})}>Семейный ужин</Button>:<>
          <label className="block">Рецепт <select className={field} disabled={busy} value={dish} onChange={e=>{recipe(e.target.value as Dish);mix([])}}>
            {Object.entries(recipes).map(([v,[name]])=><option key={v} value={v}>{name}</option>)}</select></label>
          <p>Возьми из холодильника · {need.map(k=>ingredients[k]).join(' + ')}</p>
          <div className="flex flex-wrap gap-1">{(Object.keys(ingredients) as Part[]).map(k=><Button variant={parts.includes(k)?'primary':'soft'} aria-pressed={parts.includes(k)} key={k} disabled={busy||k==='crop'&&!home.harvest}
            onClick={()=>mix(parts.includes(k)?parts.filter(v=>v!==k):[...parts,k])}>{ingredients[k]}{k==='crop'?' · '+home.harvest:''}</Button>)}</div>
          <Button disabled={busy||!canCook} onClick={()=>action.mutate({action:'cook',value:dish,parts})}>Приготовить</Button>
          <p>Основные продукты доступны всегда. Садовый десерт расходует одну порцию урожая.</p>
        </>}
      </>}
      {zone===3&&<>
        <p>Уголок · {selected.name}. Оформление сохраняется в этом браузере для твоего профиля.</p>
        <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(furniture) as (keyof Bedding)[]).map(k=>
          <label key={k} className="flex flex-wrap items-center justify-between gap-1">{furniture[k][0]}
            <select className={field} value={beds[pet][k]} onChange={e=>change(k,Number(e.target.value))}>
              {furniture[k].slice(1).map((text,i)=><option key={text} value={i}>{text}</option>)}</select></label>)}</div>
        <div className="flex flex-wrap gap-1">{stories.map(([title],i)=><Button key={i} variant="soft" onClick={()=>{read(i);turn(1);call('Сказка')}}>{title}</Button>)}</div>
        {chapter>0&&<div className="space-y-2 rounded-xl bg-indigo-950 p-3"><p>{stories[story][chapter]}</p>
          <Button onClick={()=>{turn((chapter+1)%4);call(chapter===3?'Сон':'Сказка')}}>{chapter===3?'Сладких снов':'Читать дальше'}</Button></div>}
      </>}
      {zone===4&&<HomeGames piano={home.piano} play={a=>call(a)}/>}
      {zone===5&&<div className="flex flex-wrap gap-1">{['Качели','Горка','Песочница','Батут',...(time===0?['Снежки','Санки','Коньки']:[])].map(a=>
        <Button variant="soft" key={a} onClick={()=>call(a,!['Коньки','Снежки'].includes(a))}>{a}</Button>)}</div>}
      {(zone===6||zone===7)&&<>
        <p>{zone===7?'В оранжерее можно сажать круглый год. ':''}Общая грядка · {home.seed?crops[home.seed]:'Свободна'}. У вас {home.harvest} порций урожая для десерта.</p>
        <div className="flex flex-wrap gap-1">
          {!home.seed?Object.entries(crops).map(([value,name])=><Button key={value} disabled={busy} onClick={()=>action.mutate({action:'sow',value})}>Посадить · {name}</Button>):
            home.seconds===null?<Button disabled={busy} onClick={()=>action.mutate({action:'water'})}>Полить грядку</Button>:
            home.seconds>0?<span>До урожая · {counter??home.seconds} с</span>:<Button disabled={busy} onClick={()=>action.mutate({action:'collect'})}>Собрать урожай</Button>}
          {current===3&&['apple','mushroom'].map((v,i)=><Button key={v} disabled={busy||home.picked.includes(v)} onClick={()=>action.mutate({action:'pick',value:v})}>{i?'Собрать грибы':'Собрать яблоки'}</Button>)}
        </div>
        <p>Полей один раз и подожди минуту. Растения растут и при закрытом приложении. Осенью можно собирать яблоки и грибы раз в день.</p>
      </>}
    </div>
    <div className="flex flex-wrap gap-2">
      <select aria-label="Время года" className={field} value={preview} onChange={e=>setSeason(Number(e.target.value))}>
        <option value={-1}>По календарю · {seasons[current]}</option>{seasons.map((s,i)=><option key={s} value={i}>{s}</option>)}</select>
      <Button variant={weather?'primary':'soft'} aria-pressed={weather} onClick={()=>rain(!weather)}>{land&&preview===-1?'Погода семьи':['Снег','Дождь','Ливень','Листопад'][time]}</Button>
      <Button variant={!weather?'primary':'soft'} onClick={()=>rain(false)}>Ясно</Button>
    </div>
    <p className="text-xs text-mist-300">Погода игровая. Просмотр сезона меняет пейзаж и игры, даты сбора определяет календарь семьи.</p>
    </>}
  </section>
}

export function BigHome({snapshot,id,enter,bonds,shared}:{shared?:Shared;bonds:Record<string,number>;snapshot:string;id:string;enter:()=>void}){
  const query=useQuery({queryKey:['big-house',id],queryFn:()=>rpc<Home>('family_home'),refetchInterval:5000,staleTime:0,gcTime:0})
  if(query.isLoading)return <Spinner/>
  if(!query.data)return <Button onClick={()=>void query.refetch()}>Загрузить дом ещё раз</Button>
  return <><House shared={shared} bonds={bonds} key={id+snapshot} id={id} state={JSON.parse(snapshot)} home={query.data} enter={enter}/>
    {query.isError&&<p role="alert">Проверь соединение. Дом мог измениться.</p>}</>
}
