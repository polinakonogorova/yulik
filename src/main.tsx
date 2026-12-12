import {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {initial, start, tick, flip, items, limit, type Game} from './game'
import {day} from './day'
import '@fontsource/caveat/700.css'
import '@fontsource/golos-text/400.css'
import '@fontsource/golos-text/600.css'
import '@fontsource/golos-text/700.css'
import './style.css'

type MiniApp = { ready():void, expand():void, initData?:string }
const tg=(window as Window & {Telegram?:{WebApp:MiniApp}}).Telegram?.WebApp
const initData=tg?.initData
// Remove only legacy saves from the preview. Never persist signed data or user IDs.
try {
  for(const key of Object.keys(localStorage))
    if(/^yulik:memory:v1:(guest|[0-9]+)$/.test(key)) localStorage.removeItem(key)
} catch { /* No storage required */ }

type Snapshot = Omit<Game,'deck'|'deadline'|'hideAt'> & {
  deck:(Game['deck'][number]|null)[]
  round:string|null
  version:number
  remaining:number
  hide:number
}
type View = Omit<Snapshot,'remaining'|'hide'> & {deadline:number,hideAt:number}
const messages:Record<string,string>={
  auth:'Срок входа истёк. Открой игру заново из Telegram.',
  register:'Сначала нажми «Начать» в боте, затем открой игру из чата.',
  closed:'Эта смена уже закрыта или недоступна. Загляни в чат с Юликом.',
  offline:'Не удалось подтвердить состояние игры. Таймер начатой попытки продолжает идти. Проверь соединение и попробуй ещё раз.'
}

function count(n:number,one:string,few:string,many:string){
  const suffix=n%100>=11 && n%100<=14 ? many : n%10===1 ? one :
    n%10>=2 && n%10<=4 ? few : many
  return n+' '+suffix
}
const coins=(n:number)=>count(n,'юликс','юликса','юликсов')

function App(){
  const [demo,setDemo]=useState(!initData)
  return demo ? <><GameScreen key="demo" demo/><div className="demo">Демо · без зачёта</div></>
    : <GameScreen key="live" demo={false} onDemo={()=>setDemo(true)}/>
}

function GameScreen({demo,onDemo}:{demo:boolean,onDemo?:()=>void}){
  const [g,set]=useState<View>(()=>({...initial(),round:null,version:0}))
  const [now,clock]=useState(performance.now())
  const [error,setError]=useState('')
  const [ready,setReady]=useState(demo)
  const [busy,setBusy]=useState(false)
  const pending=useRef(false)
  const {screen,attempts,best,score}=g
  const left=limit-attempts
  const pairs=g.found.length/2

  async function request(command:object){
    if(demo||pending.current) return
    pending.current=true
    setBusy(true)
    const controller=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),10000)
    try{
      const response=await fetch('/api/game',{
        method:'POST',headers:{'Content-Type':'application/json'},
        cache:'no-store',credentials:'omit',redirect:'error',
        signal:controller.signal,body:JSON.stringify({...command,initData})
      })
      const data=await response.json()
      if(!response.ok){
        setError(messages[data.error]||messages.offline)
        return
      }
      const {remaining,hide,...view}=data as Snapshot
      const time=performance.now()
      clock(time)
      set({...view,deadline:time+remaining,hideAt:hide?time+hide:0})
      setReady(true)
      setError('')
    } catch {setError(messages.offline)}
    finally{clearTimeout(timeout);pending.current=false;setBusy(false)}
  }
  const sync=()=>request({action:'state'})
  useEffect(()=>{if(!demo) void sync()},[demo])
  const begin=()=>{
    if(!demo){void request({action:'start',expected:attempts});return}
    const time=performance.now()
    clock(time)
    set({...start(g as Game,time),round:null,version:0})
  }
  function choose(pos:number){
    if(!demo){void request({action:'flip',round:g.round,version:g.version,pos});return}
    set({...flip(g as Game,pos,performance.now()),round:null,version:0})
  }
  useEffect(()=>{
    if(screen!=='play'||error) return
    const update=()=>{
      const time=performance.now()
      clock(time)
      if(demo){
        set(prev=>{
          const next=tick(prev as Game,time)
          return next===prev?prev:{...next,round:null,version:0}
        })
      }else if(time>=g.deadline || (g.hideAt && time>=g.hideAt)){
        void sync()
      }
    }
    const resume=()=>{
      if(document.visibilityState==='visible'){
        if(demo) update()
        else void sync()
      }
    }
    const timer=setInterval(update,100)
    document.addEventListener('visibilitychange',resume)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',resume)}
  },[screen,demo,g.deadline,g.hideAt,error])

  if(error) return <section className="panel notice" role="alert">
    <p>{error}</p>
    <button disabled={busy} onClick={sync}>Проверить ещё раз</button>
    <button onClick={onDemo}>Демо без зачёта</button>
  </section>
  if(!ready) return <p role="status">Загружаем игру…</p>
  if(screen==='play'||screen==='rules'){
    const seconds=screen==='rules'?day.duration_seconds:Math.max(0,Math.ceil((g.deadline-now)/1000))
    return <main className="game">
      <h1>{day.title}</h1>
      <section className="stats">
        <div>Время <b>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</b></div>
        <div>Пары <b>{pairs} / 6</b></div>
      </section>
      <section className="board" aria-label="Игровое поле">
        {g.deck.map((item,i)=>{
          const found=g.found.includes(i)
          const shown=item!==null&&(found||g.open.includes(i))
          return <button key={i} className={'card'+(shown?' shown':'')+(found?' found':'')}
            aria-label={shown?items[item]+(found?', пара найдена':''):'Карточка '+(i+1)}
            disabled={screen==='rules'||busy||shown||!!g.hideAt}
            onClick={()=>choose(i)}>
            <span className="back"><img src="/art/dog.jpg" alt=""/></span>
            <span className="front">{shown&&<img src={'/art/'+item+'.svg'} alt=""/>}{found&&<i>✓</i>}</span>
          </button>
        })}
      </section>
      {screen==='rules'&&<div className="shade">
        <section className="panel" role="dialog" aria-modal="true" aria-label="Как играть?">
          <h2>Как играть?</h2>
          <p>Открывай по две карточки и ищи пары. За каждую полную секунду в запасе получишь юликс.</p>
          <button disabled={busy} autoFocus onClick={begin}>Играть</button>
        </section>
      </div>}
    </main>
  }

  const home=screen==='home', win=screen==='win', end=screen==='end'
  const summary=win?'6 из 6 пар　·　Осталось '+count(score,'секунда','секунды','секунд'):
    end?'3 из 3 попыток':pairs+' из 6 пар　·　'+(left===1?'Осталась 1 попытка':'Осталось 2 попытки')
  function goHome(){
    set(prev=>({...prev,screen:'home'}))
  }
  function proceed(){
    if(home) set({...g,screen:left?'rules':'end'})
    else if(!left) goHome()
    else begin()
  }
  return <main className={home?'home':'result'}>
    <header>
      {!home&&<button type="button" disabled={busy} className="home-link" onClick={goHome} aria-label="Домой">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M20 12H4m7-7-7 7 7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Домой
      </button>}
      <span><img src="/art/dog.jpg" alt=""/></span>{coins(best)}
    </header>
    <div className="hero">
      {home?<h1>Юлик,<br/>кушать!</h1>:<h1>{win?'Нашли!':end?'До завтра!':'Время вышло!'}</h1>}
      <img className="dog" src={'/art/'+(home?'home.png':win?'win.png':'dog.jpg')} alt="Юлик"/>
      {!home&&<img className="mouse" src="/art/mouse.svg" alt=""/>}
    </div>
    {!home&&<div className="summary">{summary}</div>}
    <section className="panel">
      {home&&<small>ИГРА {day.day_no} ИЗ {day.days}</small>}
      <h2 className={win?"reward":""}>{home?day.title:win?coins(score):end?'Попытки закончились':'Ещё разок?'}</h2>
      <p>{home?day.body.replace("хочу мышь","хочу мышь"):win?'Все пары на месте. А мышку я теперь спрячу получше. В зачёт идёт лучший результат.':
        end?'Давай пока перекусим. Следующая игра откроется завтра в 12:00 по Москве.':
        'Пока ты искал мышку, я проверил, где сыр. У тебя ещё '+(left===1?'одна попытка!':'две попытки!')}</p>
      <button disabled={busy} onClick={proceed}>{home?(left?'Где мышь?':'Итоги игры'):left?'Сыграть ещё раз':'На главную'}</button>
    </section>
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
tg?.ready()
tg?.expand()
