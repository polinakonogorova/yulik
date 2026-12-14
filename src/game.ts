import {furniture} from '../shared/furniture.js'
import { day } from './day'

const firstItems = {
  mouse:'Мышка', apple:'Яблоко', cheese:'Сыр',
  ball:'Зелёный мяч с шипами', lion:'Игрушечный лев', sock:'Носок'
}
export const items={...firstItems,...furniture}
export const sixth={
  day_no:6,days:7,title:'Столики и стулики',
  body:'Полина хочет интерьер в стиле олд мани. Не знаю, сколько у нас там осталось мани, но давайте попробуем.'
}
type Item = keyof typeof items
export const limit = 3
export const faces = Object.keys(firstItems) as Item[]
export type Game = {
  screen:'home'|'rules'|'play'|'win'|'timeout'|'end'
  deck: Item[]
  found: number[]
  open: number[]
  deadline: number
  hideAt: number
  attempts: number
  score: number
  best: number
}

export function initial(): Game {
  return {screen:'home',deck:[...faces,...faces],found:[],open:[],
    deadline:0,hideAt:0,attempts:0,score:0,best:0}
}

export function start(g:Game, now:number, tables=false):Game {
  if(g.attempts >= limit || !['rules','timeout','win'].includes(g.screen)) return g
  const next = initial()
  if(tables) next.deck=Object.keys(furniture).flatMap(id=>[id,id]) as Item[]
  for(let i=next.deck.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1))
    const temp = next.deck[i]
    next.deck[i]=next.deck[j]
    next.deck[j]=temp
  }
  return {...next,screen:'play',deadline:now+day.duration_seconds*1000,
    attempts:g.attempts+1,best:g.best}
}

export function tick(g:Game, now:number):Game {
  if(g.screen!=='play') return g
  if(now>=g.deadline) return {...g,screen:g.attempts>=limit?'end':'timeout',open:[]}
  if(g.hideAt && now>=g.hideAt) return {...g,open:[],hideAt:0}
  return g
}

export function flip(state:Game,i:number,now:number):Game {
  const g=tick(state,now)
  if(g.screen!=='play'||g.hideAt||g.found.includes(i)||g.open.includes(i)||!g.deck[i]) return g
  const open=[...g.open,i]
  if(open.length===1) return {...g,open}
  if(g.deck[open[0]]!==g.deck[i]) return {...g,open,hideAt:now+750}
  const found=[...g.found,...open]
  const matched={...g,found,open:[]}
  if(found.length<g.deck.length) return matched
  const score=Math.floor((g.deadline-now)/1000)
  return {...matched,screen:'win',score,best:Math.max(score,g.best)}
}
