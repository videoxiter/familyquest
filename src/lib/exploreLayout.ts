// Соседство только по общей стороне. Вход во двор проходит через калитку.
export type Stop={path:number[];item:number;kind:number;turn:number}
export const pastime=['Осматривается','Отдыхает в кресле','Пьёт чай','Читает книгу','Поливает фикус','Зажигает торшер','Дремлет на пуфе','Отдыхает на скамье','Поливает цветы','Играет с водой','Ловит шишку','Зажигает фонарь','Прыгает по плитке','Отдыхает в кресле','Зажигает торшер','Дремлет на подушке']
export const seat=(k:number)=>[1,6,7,13,15].includes(k)
export function routes(cells:number[],yard:boolean){
  const n=yard?6:4
  const paths=new Map<number,number[]>(),objects=new Map<number,Stop>()
  const pairs:[Stop,Stop][]=[]
  const ground=(i:number):Stop=>({path:paths.get(i)!,item:i,kind:cells[i]%20,turn:0})
  const open=(i:number)=>cells[i]===0||cells[i]%20===12
  const entrance=yard?[3]:[0,1,2,3]
  for(const i of entrance)if(open(i))paths.set(i,[i])
  // Обход в ширину. Map посещает добавленные элементы в порядке вставки.
  for(const [i,path] of paths){
    for(const [turn,j] of [i+n,i+1,i-n,i-1].entries()){
      if(j<0||j>=cells.length||cells[j]<0||Math.abs(i%n-j%n)>1)continue
      if(open(j)){
        if(!paths.has(j))paths.set(j,[...path,j])
        if(j>i)pairs.push([ground(i),ground(j)])
      }else{
        const kind=cells[j]%20,orientation=Math.floor(cells[j]/20)%4
        if([1,7,13].includes(kind)&&(turn+2)%4!==orientation)continue
        if(!objects.has(j))objects.set(j,{path,item:j,kind,turn})
      }
    }
  }
  pairs.sort(([a,b],[c,d])=>Math.abs(a.item-b.item)-Math.abs(c.item-d.item))
  const walks=Array.from(paths.keys(),ground).sort((a,b)=>b.path.length-a.path.length)
  return {walks,objects:[...objects.values()],pairs}
}
export function chooseTrip(map:ReturnType<typeof routes>,round:number,pair:boolean):Stop[]{
  if(pair&&map.pairs.length){
    const stops=map.pairs[round%map.pairs.length]
    // В узком проходе первым идёт дальний участник, обратно выйдет ближний.
    return [...stops].sort((a,b)=>b.path.length-a.path.length)
  }
  const pool=map.objects.length&&round%3!==2?map.objects:map.walks
  const index=!map.objects.length?round:pool===map.walks?Math.floor(round/3):round-Math.floor(round/3)
  return pool.length?[pool[index%pool.length]]:[]
}
