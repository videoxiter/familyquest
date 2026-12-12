import { useEffect, useState } from 'react'
import { Button, Card } from '../components/ui'

const symbols=['🍎','🌰','🍄','🍓']
function shuffled<T>(items:T[]) {
  const result=[...items]
  for(let i=result.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1))
    ;[result[i],result[j]]=[result[j],result[i]]
  }
  return result
}

function Pairs({memory}:{memory:boolean}) {
  const [peek,show]=useState(false)
  const [used,setUsed]=useState(false)
  useEffect(()=>{
    if(!peek)return
    const timer=setTimeout(()=>show(false),3000)
    return ()=>clearTimeout(timer)
  },[peek])
  const [deck]=useState(()=>shuffled([...symbols,...symbols]))
  const [flipped,turn]=useState<number[]>([])
  const [found,keep]=useState<number[]>([])
  const [moves,count]=useState(0)
  function flip(i:number) {
    if(flipped.length!==1){turn([i]);return}
    const first=flipped[0]
    count(moves+1)
    if(deck[first]===deck[i]){
      keep([...found,first,i])
      turn([])
    }else turn([first,i])
  }
  return <div className="space-y-3">
    {memory && <Button disabled={used || found.length===8} onClick={()=>{setUsed(true);show(true)}}>{peek?'Запоминай!':used?'Подсказка использована':'Ледяная память · 3 секунды'}</Button>}
    <p>Открывай по две карточки. Собери четыре пары.</p>
    <div className="grid grid-cols-4 gap-2">{deck.map((value,i)=>{
      const visible=(memory && peek)||found.includes(i)||flipped.includes(i)
      return <button key={i} className="den-tile" data-found={found.includes(i)}
        disabled={peek||found.includes(i)||flipped.length===1 && flipped[0]===i}
        aria-label={'Карточка '+(i+1)+(visible?' '+value:' закрыта')} onClick={()=>flip(i)}>{visible?value:'?'}</button>
    })}</div>
    <p role="status">{found.length===8?'Искра: «Все пары на месте!»':flipped.length===2?'Разные! Открой следующую карточку.':'Пары · '+found.length/2+' из 4'} · Ходы · {moves}</p>
  </div>
}

function Basket() {
  const [order]=useState(()=>shuffled([...symbols,...symbols]))
  const [choices]=useState(()=>shuffled(symbols))
  const [n,next]=useState(0)
  const [wrong,hint]=useState(false)
  return n===order.length?<p role="status">Искра: «Вся корзинка собрана! Спасибо!»</p>:<div className="space-y-3">
    <p>Собери заказ Искры по порядку. Выбери то, что в рамке.</p>
    <div className="flex flex-wrap gap-1">{order.map((s,i)=><span key={i} className={'rounded-lg p-1 text-xl '+(i===n?'ring-2 ring-amber-200':i<n?'opacity-40':'')}>{i<n?'✓':s}</span>)}</div>
    <div className="grid grid-cols-4 gap-2">{choices.map(s=><button key={s} className="den-tile" onClick={()=>{
      hint(s!==order[n])
      if(s===order[n])next(n+1)
    }}>{s}</button>)}</div>
    <p role="status">{wrong?'Попробуй ещё раз. ':''}Сейчас нужен предмет {order[n]} · {n+1} из 8</p>
  </div>
}

export function Games({earned,memory}:{earned:number;memory:boolean}) {
  const [game,choose]=useState(0)
  const [round,restart]=useState(0)
  return <Card className="space-y-3">
    <h2 className="text-xl font-bold">Игры с Искрой</h2>
    <p className="text-sm text-mist-300">Открываются за одобренные дела семьи. Можно играть сколько угодно. Угощения и монеты не меняются.</p>
    <div className="flex flex-wrap gap-2">{['Найди пары','Корзинка'].map((title,i)=>{
      const goal=i===0?1:3
      return <Button key={title} variant={game===i+1?'primary':'soft'} disabled={earned<goal}
        onClick={()=>choose(i+1)}>{title}{earned<goal?' · 🔒 '+earned+'/'+goal:''}</Button>
    })}</div>
    {game!==0 && <div key={round} className="space-y-3">
      {game===1?<Pairs memory={memory}/>:<Basket/>}
      <Button variant="soft" onClick={()=>restart(round+1)}>Начать заново</Button>
      <Button variant="ghost" onClick={()=>choose(0)}>Закрыть игру</Button>
    </div>}
  </Card>
}
