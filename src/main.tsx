import {useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {initial, start, tick, flip, items, limit, type Game} from './game'
import {day} from './day'
import '@fontsource/caveat/700.css'
import '@fontsource/golos-text/400.css'
import '@fontsource/golos-text/600.css'
import '@fontsource/golos-text/700.css'
import './style.css'

type MiniApp = { ready():void, expand():void, initDataUnsafe?:{user?:{id:number}} }
const tg=(window as Window & {Telegram?:{WebApp:MiniApp}}).Telegram?.WebApp
// Local preview only. Never authorize a server request with initDataUnsafe.
const key='yulik:memory:v1:'+ (tg?.initDataUnsafe?.user?.id ?? 'guest')
function restore():Game {
  try {
    const saved=localStorage.getItem(key)
    if(saved) return tick(JSON.parse(saved),Date.now())
  } catch { /* Storage can be disabled in WebViews. */ }
  return initial()
}

function count(n:number,one:string,few:string,many:string){
  const suffix=n%100>=11 && n%100<=14 ? many : n%10===1 ? one :
    n%10>=2 && n%10<=4 ? few : many
  return n+' '+suffix
}
const coins=(n:number)=>count(n,'юликс','юликса','юликсов')

function App(){
  const [g,set]=useState(restore)
  const [now,clock]=useState(Date.now)
  const {screen,attempts,best,score}=g
  const left=limit-attempts
  const pairs=g.found.length/2
  const begin=()=>{
    const time=Date.now()
    clock(time)
    set(prev=>start(prev,time))
  }
  useEffect(()=>{
    try { localStorage.setItem(key,JSON.stringify(g)) } catch { /* In-memory only */ }
  },[g])
  useEffect(()=>{
    if(screen!=='play') return
    const update=()=>{
      const time=Date.now()
      clock(time)
      set(prev=>tick(prev,time))
    }
    const timer=setInterval(update,100)
    document.addEventListener('visibilitychange',update)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update)}
  },[screen])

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
          const shown=found||g.open.includes(i)
          return <button key={i} className={'card'+(shown?' shown':'')+(found?' found':'')}
            aria-label={shown?items[item]+(found?', пара найдена':''):'Карточка '+(i+1)}
            disabled={screen==='rules'||shown||!!g.hideAt}
            onClick={()=>{const time=Date.now();set(prev=>flip(prev,i,time))}}>
            <span className="back"><img src="/art/dog.jpg" alt=""/></span>
            <span className="front"><img src={'/art/'+item+'.svg'} alt=""/>{found&&<i>✓</i>}</span>
          </button>
        })}
      </section>
      {screen==='rules'&&<div className="shade">
        <section className="panel" role="dialog" aria-modal="true" aria-label="Как играть?">
          <h2>Как играть?</h2>
          <p>Открывай по две карточки и ищи пары. За каждую полную секунду в запасе получишь юликс.</p>
          <button autoFocus onClick={begin}>Играть</button>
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
      {!home&&<button type="button" className="home-link" onClick={goHome} aria-label="Домой">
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
      <button onClick={proceed}>{home?(left?'Где мышь?':'Итоги игры'):left?'Сыграть ещё раз':'На главную'}</button>
    </section>
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
tg?.ready()
tg?.expand()
