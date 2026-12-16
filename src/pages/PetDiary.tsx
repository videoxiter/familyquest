import type {PetMind} from '../lib/homeClock'
import {gatherings} from '../lib/homeLife'
import {rooms,activities} from '../lib/homeWorld'

const meters=['Энергия','Сытость','Чистота','Настроение','Общение','Игры','Любознательность','Уют','Увлечения']
const reasons:Record<string,string>={
  night:'Уже ночь. Пора спать',habit:'Хочется заняться любимым делом',favorite:'Вернусь в любимое место',
  rest:'Хочу немного отдохнуть',meal:'Пора перекусить',wash:'Хочу привести себя в порядок',
  mood:'Нужен уютный перерыв',company:'Пора встретиться с друзьями',play:'Хочу поиграть',
  learn:'Пора узнать что-то новое',cozy:'Мне хочется уюта',care:'Мы заботимся друг о друге',
  friends:'Вместе веселее',explore:'Посмотрю, что вокруг',choice:'Меня позвали'
}
export function PetDiary({mind,pet,actors,zone}:{mind:PetMind;pet:number;actors:{name:string}[];zone:string}){
  const max=Math.max(...mind.visits)
  const time=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
  return <div className="space-y-3 rounded-xl bg-slate-950/45 p-3">
    <p className="text-teal-100">💭 {reasons[mind.reason]} · {rooms[mind.zone]}</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {meters.map((name,i)=><label key={name} className="min-w-0 text-xs [overflow-wrap:anywhere]">{name} · {mind.needs[i]}%
        <progress className="block h-2 w-full accent-teal-300" max={100} value={mind.needs[i]}/></label>)}
    </div>
    {max>0&&<p>Любимое место · {rooms[mind.visits.indexOf(max)+1]}</p>}
    <details>
      <summary className="cursor-pointer py-2 text-amber-100">Воспоминания · {actors[pet].name}</summary>
      {!mind.memories.length&&<p>Первая запись появится после завершённого занятия.</p>}
      {mind.memories.map(e=><p key={e.at} className="border-b border-white/10 py-2">
        {time.format(e.at)} · {rooms[e.zone]} · {e.scene===null?activities[e.zone]:gatherings[e.scene]?.[1]}{e.company?' ♥':''}
      </p>)}
    </details>
    {actors.length>1&&<details>
      <summary className="cursor-pointer py-2 text-amber-100">С кем проводит время</summary>
      {actors.map((a,i)=>{
        if(i===pet)return null
        const n=mind.together[i]??0
        return <p key={i}>{a.name} · {n>=100?'Неразлучные':n>=50?'Лучшие друзья':n>=25?'Хорошие друзья':n>=10?'Друзья':n>=3?'Приятели':'Знакомые'} · встреч {n}</p>
      })}
      <p className="mt-1 text-xs">Питомцы чередуют привычных напарников и тех, с кем видятся реже. Эти встречи учитываются отдельно от игровых сердечек.</p>
    </details>}
  </div>
}
