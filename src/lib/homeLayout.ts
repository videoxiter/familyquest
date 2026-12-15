export type Layouts=Record<number,{revision:number;cells:number[]}>
export const buildZones=[1,2,3,4,8,9,10,11,12,5]
export const names=['Свободно','Кресло','Столик','Стеллаж','Фикус','Торшер','Пуф','Скамья','Клумба','Фонтан','Ель','Фонарь','Плитка','Домашнее кресло','Домашний торшер','Подушка']
export const icons=['＋','🛋️','🪵','📚','🪴','💡','🟣','🪑','🌷','⛲','🌲','🏮','🔲','🛋️','💡','🟣']
export const originals=[1,3,6]
export const paints=[0xe65962,0x1ba69e,0xffbb39,0x9165ce]
export const columns=(zone:number)=>zone===5?6:4
export const limit=(zone:number)=>zone===5?30:16
export const centers:Record<number,number>={1:-6.5,2:6.5,3:-6.5,4:6.5,5:0,8:-15,9:15,10:-15,11:15,12:23}
export function locationOf(zone:number,index:number){
  const n=columns(zone)
  return {x:centers[zone]+(index%n-(n-1)/2)*2,z:(zone===5?12:3.94)+2*Math.floor(index/n)}
}
// В каждой ячейке один предмет. Младший разряд по основанию 20 задаёт вид.
export function rotate(v:number){return v%20+20*((Math.floor(v/20)+1)%4)+80*Math.floor(v/80)}
export function place(cells:number[],from:number,to:number,kind:number){
  const next=cells.slice()
  const src=from>=0?from:kind>=13?cells.findIndex(v=>v%20===kind):-1
  if(src>=0)next[src]=cells[to]
  next[to]=src>=0?cells[src]:kind
  return next
}
// Пустой вырез может быть только с внешнего края, без оторванных от дома клеток.
export function edge(cells:number[],n:number,col:number,grow:boolean){
  if(grow){
    const i=cells.findIndex((v,i)=>v===-1&&i%n===col)
    if(i<0)return cells
    return cells.map((v,k)=>k===i?0:v)
  }
  let i=cells.length-n+col
  while(i>=0&&cells[i]===-1)i-=n
  if(i<0||cells[i]!==0)return cells
  const next=cells.slice()
  next[i]=-1
  if(next.slice(-n).every(v=>v===-1))next.splice(-n)
  return next
}
export function growRow(cells:number[],n:number){
  const next=[...cells,...Array(n).fill(-1)]
  for(let k=0;k<n;k++)next[next.findIndex((v,i)=>v===-1&&i%n===k)]=0
  return next
}
