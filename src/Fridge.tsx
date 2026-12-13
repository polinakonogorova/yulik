import {useEffect,useMemo,useRef,useState} from 'react'
import {suggestion,transfer} from '../shared/fridge.js'
import './fridge.css'

export const third={
  day_no:3,days:7,title:'Порядок в холодильнике',
  body:'Помогите найти пропавшие яблоки и навести порядок в холодильнике, чтобы наши гости не остались без фирменной шарлотки!'
}
export function fridgeResult(win:boolean,end:boolean,left:number,groups:number){
  if(win) return 'Яблоки нашлись! Полина печёт шарлотку, а я слежу, чтобы она не пропала.'
  if(end) return 'Закроем холодильник до завтра. Следующая игра в 12:00 по Москве.'
  const remaining=['','одну тройку','две тройки','три тройки','четыре тройки','пять троек','шесть троек','семь троек']
  return 'Осталось собрать '+remaining[7-groups]+'. У тебя ещё '+(left===1?'одна попытка':'две попытки')+', а я пока посторожу яблоки.'
}
const names=['Морковка','Печенье','Торт','Сыр','Яйца','','Яблоко','Масло']
type Props={cells:number[],disabled:boolean,move:(i:number,j:number)=>void}
type Drag={pointer:number,from:number,x:number,y:number}
export function Fridge({cells,disabled,move}:Props){
  const [selected,select]=useState(-1)
  const [over,hover]=useState(-1)
  const [flash,setFlash]=useState<{board:number[],shelf:number}|null>(null)
  const drag=useRef<Drag|null>(null)
  const board=flash?.board??cells
  const [source,target]=useMemo(()=>suggestion(board),[board])
  const active=selected>=0?selected:source
  const dest=over>=0?over:active===source?target:-1
  useEffect(()=>{
    if(!flash) return
    const timer=setTimeout(()=>setFlash(null),330)
    return ()=>clearTimeout(timer)
  },[flash])
  function drop(i:number,j:number){
    const result=transfer(cells,i,j)
    if(!result||disabled||flash) return
    select(-1)
    if(result.matched){
      const board=cells.slice()
      board[j]=board[i]
      board[i]=-1
      setFlash({board,shelf:Math.floor(j/3)})
    }
    move(i,j)
  }
  function tap(i:number){
    if(cells[i]===-1) drop(selected,i)
    else select(selected===i?-1:i)
  }
  function location(x:number,y:number){
    const slot=document.elementFromPoint(x,y)?.closest<HTMLButtonElement>('[data-slot]')
    return slot?Number(slot.dataset.slot):-1
  }
  return <section className="cooler" aria-label="Холодильник">
    <div className="fridge">
      <i className="grille"/><i className="lamp"/><i className="vents"/>
      <div className="lights"><i/><i/><i/></div>
      <div className="shelves">
        {Array.from({length:8},(_,row)=>
          <div className={'shelf'+(flash?.shelf===row?' cleared':'')} key={row}>
            <i/>
            {board.slice(row*3,row*3+3).map((id,k)=>{
              const i=row*3+k
              return <button key={i} data-slot={i} disabled={disabled||!!flash}
                aria-label={'Полка '+(row+1)+', место '+(k+1)+', '+(names[id]??'свободно')}
                aria-pressed={selected===i}
                className={flash?'':i===active?'chosen':i===dest?'destination':''}
                onClick={e=>{if(e.detail===0) tap(i)}}
                onPointerDown={e=>{
                  if(!e.isPrimary||e.button!==0) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  drag.current={pointer:e.pointerId,from:i,x:e.clientX,y:e.clientY}
                }}
                onPointerMove={e=>{
                  const d=drag.current
                  if(!d||d.pointer!==e.pointerId||id<0) return
                  const dx=e.clientX-d.x,dy=e.clientY-d.y
                  if(Math.hypot(dx,dy)<6&&selected!==i) return
                  select(i)
                  const j=location(e.clientX,e.clientY)
                  hover(cells[j]===-1?j:-1)
                  e.currentTarget.querySelector<HTMLElement>('.food')!.style.transform='translate('+dx+'px,'+dy+'px) scale(1.13)'
                }}
                onLostPointerCapture={e=>{
                  drag.current=null
                  hover(-1)
                  e.currentTarget.querySelector<HTMLElement>('.food')?.style.removeProperty('transform')
                }}
                onPointerUp={e=>{
                  const d=drag.current
                  if(!d||d.pointer!==e.pointerId) return
                  e.currentTarget.querySelector<HTMLElement>('.food')?.style.removeProperty('transform')
                  drag.current=null
                  hover(-1)
                  if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<6) tap(i)
                  else drop(d.from,location(e.clientX,e.clientY))
                }}>
                {id<0?<i/>:<span className={'food food-'+id}>
                  <img draggable={false} src={'/art/fridge/'+id+'.svg'} alt=""/>
                  {id===4&&<img draggable={false} src="/art/fridge/5.svg" alt=""/>}
                </span>}
              </button>
            })}
          </div>)}
      </div>
    </div>
  </section>
}
