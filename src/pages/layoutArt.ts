import {columns,locationOf,paints} from '../lib/homeLayout'
import {upstairs} from '../lib/homeWorld'

type Shape=(c:number,x:number,y:number,z:number,w:number,h:number,d:number)=>void
type Brush={box:Shape;oval:Shape;cyl:(c:number,x:number,y:number,z:number,r:number,h:number)=>void;tip:(c:number,x:number,y:number,z:number,r:number,h:number)=>void}
const oak=0x8c4b35,cream=0xffefcf,ink=0x343753,leaf=0x339758
export function extension(zone:number,cells:number[],ground:number,brush:Brush,origin:(x:number,y:number,z:number,angle:number)=>void,editing:boolean){
  const {box,oval,cyl,tip}=brush
  const n=columns(zone),garden=zone===5
  cells.forEach((v,i)=>{
    if(v===-1)return
    const {x,z}=locationOf(zone,i)
    origin(x,upstairs(zone)?5:0,z,0)
    box(garden?ground:i%2?0xf9bd87:0xea9b69,0,-.15,0,2,.29,2)
    if(editing||!garden){
      for(const s of [-1,1])box(cream,s*.97,.002,0,.033,.013,2)
      box(cream,0,.002,.97,2,.013,.04)
    }
    for(const dir of [-1,1]){
      if(i%n+dir>=0&&i%n+dir<n&&cells[i+dir]!==-1)continue
      const side=dir*.95
      box(oak,side,.24,0,.086,.12,2)
      box(cream,side,.21,.9,.13,.61,.14)
    }
    if(i>=cells.length-n||cells[i+n]===-1){
      box(oak,0,-.11,.96,2,.27,.12)
      if(garden)for(let k=-2;k<=2;k++)box(cream,k*.4,.26,.95,.23,.55,.09)
    }
    if(!v)return
    origin(x,upstairs(zone)?5:0,z,Math.floor(v/20)%4*Math.PI/2)
    const c=paints[Math.floor(v/80)],kind=v%20
    function legs(h:number){
      for(const a of [-.61,.61])for(const b of [-.42,.42])box(oak,a,h/2,b,.13,h,.13)
    }
    switch(kind){
      case 1:case 13:
        legs(.36);box(c,0,.51,0,1.56,.52,1.38);box(c,0,1.01,-.56,1.6,1.32,.37)
        for(const s of [-1,1])box(c,s*.74,.87,0,.23,.4,1.4)
        oval(cream,0,1,-.28,.45,.32,.19);break
      case 2:
        legs(.79);box(c,0,.83,0,1.69,.16,1.25)
        cyl(cream,.37,1.08,0,.19,.35);cyl(oak,.37,1.26,0,.15,.02)
        box(ink,-.31,.96,0,.61,.1,.76);break
      case 3:
        for(const s of [-1,1])box(c,s*.78,1,0,.13,2.1,.69)
        for(let j=0;j<3;j++){
          box(oak,0,.11+j*.64,0,1.61,.13,.68)
          for(let k=0;k<6;k++)box(paints[(k+j)%4],-.59+.23*k,.38+j*.64,0,.2,.4+k%2*.13,.47)
        }
        box(c,0,2,0,1.67,.14,.72);break
      case 4:
        cyl(c,0,.34,0,.49,.7);cyl(cream,0,.7,0,.54,.11);cyl(oak,0,1,0,.08,1.1)
        for(let j=0;j<6;j++)oval(j%2?leaf:0x84b943,.38*Math.sin(j*2),1+j*.16,.34*Math.cos(j*2),.34,.42,.29)
        break
      case 5:case 14:case 11:
        cyl(ink,0,.09,0,.44,.17);cyl(oak,0,1.08,0,.07,2.1)
        cyl(kind===11?cream:c,0,2,0,.43,.61);tip(c,0,2.48,0,.55,.43)
        oval(0xffdf77,0,1.67,0,.23,.21,.23);break
      case 6:case 15:
        oval(c,0,.31,0,.8,.34,.69);oval(cream,0,.64,0,.1,.04,.1);break
      case 7:
        legs(.55)
        for(let k=0;k<3;k++){
          box(oak,0,.59,k*.33-.33,1.72,.13,.29)
          box(c,0,.83+k*.23,-.49,1.73,.19,.12)
        }
        break
      case 8:
        box(oak,0,.17,0,1.62,.35,1.31)
        for(let j=0;j<6;j++){
          const a=j%3*.51-.51,b=j<3?-.32:.32
          cyl(leaf,a,.53,b,.047,.45);oval(c,a,.8,b,.24,.22,.21);oval(0xffea65,a,.81,b+.17,.11,.11,.07)
        }
        break
      case 9:
        cyl(c,0,.21,0,.89,.41);cyl(0x74cfee,0,.42,0,.76,.04)
        cyl(cream,0,.74,0,.17,.74);cyl(c,0,1.12,0,.5,.18)
        for(let j=0;j<7;j++)oval(0x78e6ff,.28*Math.cos(j),1.31+j%3*.14,.28*Math.sin(j),.073,.17,.073)
        break
      case 10:
        cyl(oak,0,.43,0,.15,.88)
        for(let j=0;j<3;j++)tip(j%2?leaf:0x21775d,0,1+j*.55,0,.84-j*.15,1.37)
        oval(c,0,2.78,0,.16,.16,.16);break
      case 12:
        for(const a of [-.48,.48])for(const b of [-.48,.48])box(a===b?c:cream,a,.034,b,.91,.08,.91)
    }
  })
}
