import {missed,type Entry} from '../lib/homeLife'
import {activities} from '../lib/homeWorld'

export function journal(id:string,hour:(ms:number)=>number){
  const key='fq-life-v1:'+id
  const visits:Record<string,number[]>={}
  let entries:Entry[]=[],last=0,party='',saved=true
  try{
    const v=JSON.parse(localStorage.getItem(key)??'{}')
    if(v.visits&&typeof v.visits==='object'){
      for(const [pet,counts] of Object.entries(v.visits)){
        if(Array.isArray(counts)&&counts.length===activities.length&&counts.every(n=>Number.isSafeInteger(n)&&n>=0))visits[pet]=counts
      }
    }
    last=Number(v.last)||0;party=String(v.party??'')
    if(Array.isArray(v.entries))entries=v.entries.filter((e:Entry)=>Number.isFinite(e?.at)&&typeof e?.title==='string').slice(0,20)
  }catch{saved=false}
  const away=missed(last,Date.now(),hour,activities)
  function save(){
    try{localStorage.setItem(key,JSON.stringify({entries,visits,last:Date.now(),party}))}
    catch{saved=false}
  }
  function record(title:string){
    const at=Date.now()
    if(entries[0]?.title===title&&at-entries[0].at<60000)return
    entries=[{at,title},...entries.slice(0,19)];save()
  }
  return {habits:(pet:string)=>visits[pet]??=activities.map(()=>0),record,save,celebrate(day:string){party=day;save()},celebrated:(day:string)=>party===day,
    read:()=>({entries,away,saved})}
}
