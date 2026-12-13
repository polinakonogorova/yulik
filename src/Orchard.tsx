import {useEffect,useMemo,useRef,useState} from 'react'
import {adjacent,hint,preview} from '../shared/apples.js'

export const fourth={
  day_no:4,days:7,title:'Следствие ведёт Юлик',
  body:'Помогите найти пропавшие яблоки для рецепта шарлотки. Я пока проверю, нет ли улик у меня во рту.'
}
const names=['','Печенье','Кусочек торта','','Два яйца','','Яблоко','Сливочное масло','Мука']
type Props={cells:number[],first:boolean,disabled:boolean,move:(i:number,j:number)=>void}
export function Orchard({cells,first,disabled,move}:Props){
  const [selected,select]=useState(-1)
  const [flash,show]=useState<ReturnType<typeof preview>>(null)
  const [idle,setIdle]=useState(false)
  const drag=useRef<{id:number,i:number,x:number,y:number}|null>(null)
  const pair=useMemo(()=>first?[7,13]:hint(cells),[first,cells])
  useEffect(()=>{
    if(disabled||flash) return
    const timer=setTimeout(()=>setIdle(true),5000)
    return ()=>clearTimeout(timer)
  },[cells,disabled,flash,selected])
  useEffect(()=>{
    if(!flash) return
    const timer=setTimeout(()=>show(null),270)
    return ()=>clearTimeout(timer)
  },[flash])
  function attempt(i:number,j:number){
    select(-1)
    setIdle(false)
    const result=preview(cells,i,j)
    if(!result){
      const swapped=cells.slice()
      swapped[i]=cells[j]
      swapped[j]=cells[i]
      show({cells:swapped,hit:new Set()})
      return
    }
    show(result)
    move(i,j)
  }
  function tap(i:number){
    if(disabled||flash) return
    if(adjacent(selected,i)) attempt(selected,i)
    else select(i===selected?-1:i)
  }
  return <section className="orchard" aria-label="Собери 12 яблок">
    <div>{(flash?.cells??cells).map((id,i)=>{
      const guide=!flash&&(first||idle)&&pair?.[selected<0?0:1]===i&&(selected<0||selected===pair?.[0])
      return <button key={i} aria-label={names[id]+', ряд '+(1+Math.floor(i/6))+', место '+(1+i%6)}
        aria-pressed={selected===i} disabled={disabled||!!flash}
        className={flash?.hit.has(i)?'matched':selected===i?'selected':guide?'suggested':''}
        onClick={e=>{if(e.detail===0) tap(i)}}
        onPointerDown={e=>{
          if(!e.isPrimary||e.button!==0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,i}
        }}
        onPointerCancel={()=>{drag.current=null}}
        onPointerUp={e=>{
          const start=drag.current
          if(!start||start.id!==e.pointerId||disabled||flash) return
          drag.current=null
          const x=e.clientX-start.x,y=e.clientY-start.y
          if(Math.max(Math.abs(x),Math.abs(y))<14) return tap(start.i)
          const target=start.i+(Math.abs(x)>Math.abs(y)?Math.sign(x):6*Math.sign(y))
          if(adjacent(start.i,target)) attempt(start.i,target)
        }}>
        <span className={'food food-'+id}>
          <img alt="" src={'/art/apple/'+id+'.svg'}/>
          {id===4&&<img alt="" src="/art/apple/5.svg"/>}
        </span>
      </button>
    })}</div>
  </section>
}
