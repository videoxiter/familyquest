// Звуки включаются только жестом пользователя.
export function houseSound(){
  let ctx:AudioContext|undefined,beat=0
  function tone(hz:number,duration:number,volume:number,delay=0){
    if(!ctx||ctx.state!=='running')return
    const osc=ctx.createOscillator(),gain=ctx.createGain(),now=ctx.currentTime+delay
    osc.type='sine';osc.frequency.value=hz
    gain.gain.setValueAtTime(.0001,now)
    gain.gain.exponentialRampToValueAtTime(volume,now+.017)
    gain.gain.exponentialRampToValueAtTime(.0001,now+duration)
    osc.connect(gain);gain.connect(ctx.destination)
    osc.start(now);osc.stop(now+duration+.01)
  }
  return {
    async enable(on:boolean){
      if(!on){const previous=ctx;ctx=undefined;await previous?.close();return}
      ctx??=new AudioContext();await ctx.resume()
      tone(523,.3,.045);tone(784,.4,.04,.16)
    },
    frame(t:number,zone:number,walking:boolean,wet:boolean){
      if(!ctx||t<beat)return
      beat=t+(walking?.42:wet?1.1:2.6)
      if(walking)tone(108,.114,.04)
      else if(wet){tone(662,.15,.014);tone(820,.16,.012,.18)}
      else if(zone===13||zone===14||zone===6){tone(1280,.18,.019);tone(1610,.22,.014,.14)}
      else if(zone!==3)tone(zone===9?91:330,.53,.013)
    },
    chime(){[523,659,784,1046].forEach((n,i)=>tone(n,.53,.032,i*.13))},
    dispose(){void ctx?.close();ctx=undefined}
  }
}
