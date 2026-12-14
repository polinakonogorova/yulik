import {feastPositions} from './Feast'
import {Cookie,cookieNames,cookiePositions} from './Cookies'
export const second={
  day_no:2,days:7,title:'Я хочу быть пылесосом',
  body:'Фан-факт обо мне. Я по звуку ножа могу отличить морковку на столе и за 2 секунды прибежать на место делёжки.'
}
const foodNames=['Морковка','Печенье','Кусочек торта','Сыр','Два яйца','','Яблоко','Сливочное масло','Мука']
const foodPositions=[
  [179,29,7],
  [148.72,311.01,11],
  [148.72,84.99,11],
  [209.28,84.98,-5],
  [292.01,167.72,-12],
  [179,140,5],
  [229.23,169,-9],
  [292.01,228.28,9],
  [229.23,227,8],
  [325.36,282.5,-6],
  [261.73,280.73,-10],
  [325.35,113.5,5],
  [209.29,311.02,-6],
  [261.74,115.27,-8],
  [179,367,-8],
  [179,256,5],
  [32.64,113.5,-10],
  [128.77,227,-4],
  [96.27,280.73,10],
  [65.99,228.29,-8],
  [128.77,169,9],
  [32.64,282.5,-9],
  [65.99,167.72,7],
  [96.27,115.27,-4]
]
function Food({id}:{id:number}){
  return <span className={'food food-'+id}>
    <img alt="" src={'/art/food/'+id+'.svg'}/>
    {id===4&&<img alt="" src="/art/food/5.svg"/>}
  </span>
}
type Props={day:number,foods:number[],picked:number[],tray:number[],disabled:boolean,choose:(i:number)=>void}
export function Triple({day,foods,picked,tray,disabled,choose}:Props){
  const bakery=day===5
  const names=bakery?cookieNames:foodNames
  const positions=day===7?feastPositions:bakery?cookiePositions:foodPositions
  const Item=bakery?Cookie:Food
  return <>
    <section className={'tray'+(tray.length===7?' full':'')} aria-label="Лоток" aria-live="polite">
      {Array.from({length:7},(_,i)=><div key={i} aria-label={names[tray[i]]||'Пусто'}>
        {tray[i]!=null&&<Item key={tray[i]} id={tray[i]}/>}
      </div>)}
    </section>
    <section className="snow" aria-label={bakery?'Печенье':'Продукты'}>
      <div>{positions.map(([x,y,r],i)=>{
        const empty=picked.includes(i)
        return <button key={i} style={{left:x/358*100+'%',top:y/396*100+'%',transform:'translate(-50%,-50%) rotate('+r+'deg)'}}
          disabled={empty||disabled} aria-label={empty?'Взято':names[foods[i]]}
          className={empty?'empty':''} onClick={()=>choose(i)}>
          {!empty&&<Item id={foods[i]}/>}
        </button>
      })}</div>
    </section>
  </>
}
