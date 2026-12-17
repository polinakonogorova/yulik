import {fifth,cookieResult} from './Cookies'
import {Fridge,third,fridgeResult} from './Fridge'
import {shelves,transfer} from '../shared/fridge.js'
import {Orchard,fourth} from './Orchard'
import {opening,deal,swap} from '../shared/apples.js'
import {Triple,second} from './Triple'
import {seventh,feastResult} from './Feast'
import {tripleGames,layout,trayFor} from '../shared/triples.js'
import {furniture} from '../shared/furniture.js'
import {Garland} from './Garland'
import {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {initial, start, tick, flip, items, sixth, limit, type Game} from './game'
import {day} from './day'
import '@fontsource/caveat/700.css'
import '@fontsource/golos-text/400.css'
import '@fontsource/golos-text/600.css'
import '@fontsource/golos-text/700.css'
import './style.css'

type MiniApp = {
  ready():void
  expand():void
  initData?:string
  isVersionAtLeast?(version:string):boolean
  isVerticalSwipesEnabled?:boolean
  disableVerticalSwipes?():void
  enableVerticalSwipes?():void
}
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
  today?:Pick<typeof day,'title'|'body'|'day_no'|'days'>
  cells?:number[]
  groups?:number
  apples?:number
  foods?:number[]
  picked?:number[]
  frozen?:number
  replayDisabled?:boolean
  completed?:boolean
  available?:boolean
  ended?:boolean
  hide:number
}
type View = Omit<Snapshot,'remaining'|'hide'> & {deadline:number,hideAt:number}
const messages:Record<string,string>={
  auth:'Срок входа истёк. Открой игру заново из Telegram.',
  register:'Сначала нажми «Начать» в боте, затем открой игру из чата.',
  closed:'Эта смена уже закрыта или недоступна. Загляни в чат с Юликом.',
  setup:'Сервер игры ещё не настроен. Зачёт пока недоступен.',
  offline:'Не удалось обновить данные. Попробуй ещё раз.'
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
  const [g,set]=useState<View>(()=>({...initial(),round:null,version:0,
    today:demo?[second,third,fourth,fifth,sixth,seventh].find(d=>String(d.day_no)===new URLSearchParams(location.search).get('day')):undefined}))
  const [now,clock]=useState(performance.now())
  const [error,setError]=useState('')
  const [ready,setReady]=useState(demo)
  const [busy,setBusy]=useState(false)
  const pending=useRef(false)
  const [queue,enqueue]=useState<number[]>([])
  const nextSend=useRef(0)
  const retried=useRef(false)
  const {screen,attempts,best,score}=g
  const left=limit-attempts
  const pairs=g.found.length/2

  const tables=g.today?.day_no===6
  const bakery=g.today?.day_no===5
  const finale=g.today?.day_no===7
  const triple=tripleGames.find(t=>t.day===g.today?.day_no)
  const initialFoods=triple?.foods??layout
  const fridge=g.today?.day_no===3
  const groups=g.groups??0
  const apple=g.today?.day_no===4
  // Telegram handles sheet gestures outside the browser's touch-action rules.
  const protectDrag=(fridge||apple)&&screen==='play'&&!error
  useEffect(()=>{
    if(!protectDrag||!tg?.isVersionAtLeast?.('7.7')||tg.isVerticalSwipesEnabled===false||
      !tg.disableVerticalSwipes||!tg.enableVerticalSwipes) return
    tg.disableVerticalSwipes()
    return ()=>{tg.enableVerticalSwipes?.()}
  },[protectDrag])
  useEffect(()=>{
    const folder=tables?'furniture':bakery?'cookies':triple?'food':null
    if(!folder) return
    const names=tables?Object.keys(furniture):Array.from({length:bakery?8:9},(_,i)=>String(i))
    const images=names.map(name=>{
      const img=new Image()
      img.src='/art/'+folder+'/'+name+'.svg'
      return img
    })
    return ()=>{images.length=0}
  },[tables,bakery,triple])
  const cells=g.cells??(fridge?shelves:opening), apples=g.apples??0
  const current=finale?seventh:tables?sixth:bakery?fifth:fridge?third:apple?fourth:triple?second:g.today??day
  const foods=g.foods??initialFoods, picked=g.picked??[]
  // Preview only visible tiles. Scores, deadlines and hidden faces come from the server.
  const visiblePicks=triple&&queue.length?[...picked,...queue]:picked
  const tray=trayFor(foods,visiblePicks)
  const triples=(visiblePicks.length-tray.length)/3
  const completed=g.completed??(screen==='win'||best>0)
  const canRepeat=left>0 && !g.replayDisabled && !g.ended && g.available!==false
  const locked=g.ended?'Неделя завершена':completed?'Игра пройдена':!left?'Попытки закончились':
    g.available===false?'Пока недоступна':''
  async function request(command:object,returnHome=false,queuedPos?:number){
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
      if(view.screen!=='play'||view.round!==g.round||hide||view.today?.day_no!==g.today?.day_no){
        enqueue([])
        retried.current=false
      }else if(queuedPos!==undefined){
        const accepted=view.picked?.includes(queuedPos)||view.open.includes(queuedPos)||view.found.includes(queuedPos)
        if(accepted){
          enqueue(q=>q.slice(1))
          retried.current=false
        }else if(view.version===g.version&&!retried.current){
          // A faster second request can arrive inside the server's 150 ms guard.
          retried.current=true
          nextSend.current=performance.now()+165
        }else{
          enqueue([])
          retried.current=false
        }
      }else if(view.version!==g.version){
        enqueue([])
      }
      const time=performance.now()
      clock(time)
      const won=view.completed??(view.screen==='win'||view.best>0)
      const showHome=returnHome && view.screen!=='play'
      // The server clears a finished board. Keep only the pairs already revealed
      // in this round, including the last pair just confirmed by the server.
      if(!showHome && view.round===g.round && ['win','timeout','end'].includes(view.screen)){
        const deck=[...view.deck]
        for(let i=0;i<view.found.length;i+=2){
          const a=view.found[i], b=view.found[i+1]
          deck[a]=deck[b]=deck[a]??deck[b]??g.deck[a]??g.deck[b]
        }
        view.deck=deck
      }
      set({...view,completed:won,screen:showHome?'home':view.screen,
        deadline:time+remaining,hideAt:hide?time+hide:0})
      setReady(true)
      setError('')
    } catch {setError(messages.offline)}
    finally{clearTimeout(timeout);pending.current=false;setBusy(false)}
  }
  const sync=()=>request({action:'state'})
  const loadHome=()=>request({action:'state'},true)
  useEffect(()=>{if(!demo) void loadHome()},[demo])
  useEffect(()=>{
    if(demo||screen==='play') return
    const resume=()=>{if(document.visibilityState==='visible') void loadHome()}
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('online',resume)
    // Refresh at Moscow noon even if the home screen remains open.
    const now=new Date()
    const noon=new Date(now)
    noon.setUTCHours(9,0,0,0)
    const wait=(noon.getTime()-now.getTime()+86400000)%86400000+1000
    const timer=setTimeout(resume,wait)
    return ()=>{
      document.removeEventListener('visibilitychange',resume)
      window.removeEventListener('online',resume)
      clearTimeout(timer)
    }
  },[demo,screen,g.today?.day_no])
  const begin=()=>{
    if(!canRepeat||busy||error) return
    if(!demo){void request({action:tables?'furnitureStart':fridge?'fridgeStart':apple?'appleStart':triple?.start??'start',expected:attempts});return}
    const time=performance.now()
    clock(time)
    if(apple||fridge){
      set({...g,screen:'play',deadline:time+60000,attempts:attempts+1,
        score:0,cells:fridge?shelves:deal(attempts),groups:0,apples:0,version:0})
    }else if(triple){
      const foods=[...initialFoods]
      if(attempts) for(let i=foods.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1))
        ;[foods[i],foods[j]]=[foods[j],foods[i]]
      }
      set({...g,screen:'play',deadline:time+60000,attempts:attempts+1,
        score:0,foods,picked:[],frozen:undefined})
    }else set({...start(g as Game,time,tables),today:g.today,completed,round:null,version:0})
  }
  function move(pos:number,target:number){
    if(!demo){void request({action:fridge?'transfer':'swap',round:g.round,version:g.version,pos,target});return}
    const ms=g.deadline-performance.now()
    if(ms<=0||screen!=='play') return
    const next=fridge?transfer(cells,pos,target):swap(cells,apples,pos,target)
    if(!next) return
    const score=Math.floor(ms/1000)
    set({...g,...next,version:g.version+1,...(('groups' in next?next.groups===7:next.apples===12)?
      {screen:'win' as const,score,best:Math.max(best,score),completed:true}:{})})
  }
  const action=tables?'furnitureFlip':triple?.pick??'flip'
  const buffered=!demo&&(tables||!!triple)
  const queueFull=tables?g.open.length+queue.length>=2:queue.length>=4||tray.length>=7
  useEffect(()=>{
    if(error){
      enqueue([])
      retried.current=false
    }
  },[error])
  useEffect(()=>{
    if(!buffered||busy||error||screen!=='play'||!queue.length||g.hideAt) return
    const pos=queue[0]
    const timer=setTimeout(()=>{
      if(pending.current||performance.now()>=g.deadline) return
      nextSend.current=performance.now()+165
      void request({action,round:g.round,version:g.version,pos},false,pos)
    },Math.max(0,nextSend.current-performance.now()))
    return ()=>clearTimeout(timer)
  },[buffered,busy,error,screen,queue,g,action])
  function choose(pos:number){
    if(buffered){
      if(!queueFull&&!g.hideAt&&screen==='play'&&performance.now()<g.deadline)
        enqueue(q=>q.includes(pos)?q:[...q,pos])
      return
    }
    if(!demo){void request({action,round:g.round,version:g.version,pos});return}
    if(triple){
      const ms=g.deadline-performance.now()
      if(ms<=0||picked.includes(pos)||screen!=='play') return
      const next=[...picked,pos]
      if(next.length===24){
        const score=Math.floor(ms/1000)
        set({...g,picked:next,completed:true,screen:'win',score,best:Math.max(best,score)})
      }else if(trayFor(foods,next).length===7){
        set({...g,picked:next,screen:left?'timeout':'end',frozen:Math.ceil(ms/1000)})
      }else set({...g,picked:next})
      return
    }
    const next=flip(g as Game,pos,performance.now())
    set({...next,completed:completed||next.screen==='win',round:null,version:0})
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
      }else if(tables&&g.hideAt&&time>=g.hideAt&&time<g.deadline){
        // The next furnitureFlip clears expired mismatches in the same transaction.
        set(prev=>prev.hideAt&&prev.hideAt<=time?{...prev,hideAt:0,open:[],
          deck:prev.deck.map((item,i)=>prev.open.includes(i)?null:item)}:prev)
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
  },[screen,demo,g.deadline,g.hideAt,error,tables])

  if(error&&screen==='play') return <section className="panel notice" role="alert">
    <p>{error} Время текущей попытки отсчитывает сервер.</p>
    <button disabled={busy} onClick={sync}>Обновить игру</button>
  </section>
  function goHome(){
    set(prev=>({...prev,completed,screen:'home',open:[],found:[],deck:Array(12).fill(null)}))
    if(!demo) void loadHome()
  }
  if(!error && screen!=='home'){
    const win=screen==='win', end=screen==='end'
    const finished=win||end||screen==='timeout'
    const seconds=finished?(win?score:g.frozen??0):screen==='rules'?day.duration_seconds:
      Math.max(0,Math.ceil((g.deadline-now)/1000))
    const full=tray.length===7
    const result=finale&&finished?feastResult(win,end,full,coins(score)):bakery&&finished?cookieResult(win,end,tray,coins(score)):null
    return <main className={finale?'game second feast':tables?'game furniture':bakery?'game second bakery':fridge?'game second third cold':apple?'game second third':triple?'game second':'game'}>
      <h1>{current.title}</h1>
      <section className="stats">
        <div>Время <b>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</b></div>
        <div>{apple?'Яблоки':triple||fridge?'Тройки':'Пары'} <b>{fridge?groups+' / 7':apple?apples+' / 12':triple?triples+' / 8':pairs+' / 6'}</b></div>
      </section>
      {fridge?<Fridge cells={cells} disabled={screen!=='play'||busy} move={move}/>:apple?<Orchard cells={cells} first={attempts<=1&&g.version===0}
        disabled={screen!=='play'||busy} move={move}/>:triple?<Triple day={triple.day} foods={foods} picked={visiblePicks} tray={tray}
        disabled={screen!=='play'||(buffered?queueFull:busy)} choose={choose}/>:<section className="board" aria-label="Игровое поле">
        {g.deck.map((item,i)=>{
          const found=g.found.includes(i)
          const shown=item!==null&&(found||g.open.includes(i))
          return <button key={i} className={'card'+(shown?' shown':'')+(found?' found':'')+(queue.includes(i)?' waiting':'')}
            aria-label={shown?items[item]+(found?', пара найдена':''):'Карточка '+(i+1)}
            disabled={screen!=='play'||(buffered?queueFull||queue.includes(i):busy)||shown||!!g.hideAt}
            onClick={()=>choose(i)}>
            <span className="back"><img src="/art/dog.jpg" alt=""/></span>
            <span className="front">{shown&&<img src={(tables?'/art/furniture/':'/art/')+item+'.svg'} alt=""/>}{found&&<i>✓</i>}</span>
          </button>
        })}
      </section>}
      {screen==='rules'&&<div className="shade">
        <section className="panel" role="dialog" aria-modal="true" aria-label="Как играть?">
          <h2>Как играть?</h2>
          <p>{finale?'Нажимай на еду, чтобы убрать её со стола. Три одинаковых предмета в лотке исчезнут. Собери 8 троек за минуту.':tables?'Открывай по две карточки и ищи одинаковую мебель. Собери 6 пар за минуту.':bakery?'Нажимай на печенье. Три одинаковых в лотке исчезнут. Собери 8 троек за минуту. Если все 7 мест заняты, а тройки нет, игра окончена.':fridge?'Перетаскивай продукты на свободные места. Три одинаковых на одной полке исчезнут. Освободи все полки за минуту! Можно нажать на продукт, затем на свободное место.':apple?'Меняй соседние фишки местами. Собери в ряд по горизонтали или вертикали хотя бы три одинаковых продукта. Найди 12 яблок за минуту. Можно нажать на две соседние фишки по очереди.':triple?'Нажимай на продукты. Три одинаковых в лотке исчезнут. Собери 8 троек за минуту. Если лоток заполнится без тройки, раунд закончится.':
            'Открывай по две карточки и ищи пары. За каждую полную секунду в запасе получишь юликс.'}</p>
          <button disabled={busy} autoFocus onClick={begin}>Играть</button>
        </section>
      </div>}
      {finished&&<div className="shade outcome">
        <section className="panel" role="dialog" aria-modal="true" aria-labelledby="outcome-title">
          <h2 id="outcome-title" className={end&&!finale?'exhausted':fridge&&win?'tidy':''}>
            {result?result[0]:apple&&win?'Дело раскрыто!':win?(tables?'Готово! +':fridge?'Порядок! +':triple?'Чисто! +':'Нашли! +')+coins(score):end?'Попытки закончились':full?'Лоток забит!':'Время вышло!'}
          </h2>
          <p>{tables?(
            win?'Полина, я всё расставил. Красное кресло у окна уже занято. Мной.':
            end?'На сегодня всё. Завтра открываем кафе. Я уже занял тебе столик!':
            'Кажется, я слишком долго выбирал кресло. У нас ещё '+(left===1?'одна попытка!':'две попытки!')
          ):result?result[1]:fridge?fridgeResult(win,end,left,groups):apple?(
            win?'Все 12 яблок на месте. А вот куда делась шарлотка, я не знаю. Честно. +'+coins(score)+'!':
            end?'На сегодня следствие окончено. Новое задание завтра в 12:00 по Москве.':
            'Нашли '+count(apples,'яблоко','яблока','яблок')+' из 12. '+
            (apples===9?'Ещё три где-то между кухней и прихожей. ':'Поищи ещё между кухней и прихожей. ')+
            (left===1?'Осталась одна попытка.':'Осталось две попытки.')
          ):triple&&!end?(
            win?'Все 8 троек собраны. Полина, можешь убирать пылесос обратно в шкаф.':
            full?'Я бы ещё съел, но места нет. Попробуй сначала собрать три одинаковых продукта.':
            'Пока я выбирал между сыром и тортом, минута пролетела. Ещё разок?'
          ):win?'Все пары на месте. А мышку я теперь спрячу получше. В зачёт идёт лучший результат.':
            end?'Давай пока перекусим. Следующая игра откроется завтра в 12:00 по Москве.':
            'Пока ты искал мышку, я проверил, где сыр. У тебя ещё '+(left===1?'одна попытка!':'две попытки!')}</p>
          <div className={canRepeat?'actions pair':'actions'}>
            {canRepeat&&<button autoFocus disabled={busy} onClick={begin}>Сыграть ещё раз</button>}
            <button autoFocus={!canRepeat} disabled={busy} onClick={goHome}>Домой</button>
          </div>
        </section>
      </div>}
    </main>
  }

  function proceed(){
    if(ready&&!locked&&!error) set({...g,screen:'rules',cells:undefined,groups:0,apples:0,version:0,foods:undefined,picked:[],frozen:undefined,open:[],found:[],deck:Array(12).fill(null)})
  }
  return <main className={finale?'home second third feast':tables?'home second third furniture':bakery?'home second third bakery':fridge?'home second third cold':apple?'home second third':triple?'home second':'home'}>
    <header>
      <span><img src="/art/dog.jpg" alt=""/></span>{ready?coins(best):'— юликсов'}
    </header>
    <div className="hero">
      <Garland/>
      {(apple||fridge)&&<img className="home-apple" src="/art/apple/home.svg" alt=""/>}
      <h1>Юлик,<br/>кушать!</h1>
      <img className="dog" src="/art/home.png" alt="Юлик"/>
    </div>
    <section className="panel">
      <small>{ready?'ИГРА '+current.day_no+' ИЗ '+current.days:'ЮЛИК, КУШАТЬ!'}</small>
      <h2>{ready?current.title:'Игра дня'}</h2>
      <p>{!ready?(error||'Загружаем игру…'):current.body.replace("хочу мышь","хочу мышь")}</p>
      {error&&ready&&<p role="alert">{error}</p>}
      {error?<><button disabled={busy} onClick={loadHome}>{busy?'Обновляем…':'Обновить'}</button>
        {!ready&&<button className="try-demo" onClick={onDemo}>Демо без зачёта</button>}</>:
        <button disabled={busy||!ready||!!locked} onClick={proceed}>
          {!ready?'Загрузка…':locked||(tables||fridge||apple||triple?'Играть':'Где мышь?')}
        </button>}
    </section>
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
tg?.ready()
tg?.expand()
