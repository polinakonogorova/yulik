import {tripleGames} from '../shared/triples.js'
import {slots} from '../shared/fridge.js'
import {adjacent} from '../shared/apples.js'
import {createHmac,timingSafeEqual} from 'node:crypto'

export function telegramId(raw,token,now=Math.floor(Date.now()/1000)){
  if(!token || typeof raw!=='string' || !raw || raw.length>8192) return null
  const p=new URLSearchParams(raw)
  if(new Set(p.keys()).size!==p.size) return null
  const hash=p.get('hash')
  if(!hash || !/^[a-f0-9]{64}$/.test(hash)) return null
  p.delete('hash')
  p.sort()
  const check=Array.from(p,([k,v])=>k+'='+v).join('\n')
  const key=createHmac('sha256','WebAppData').update(token).digest()
  const digest=createHmac('sha256',key).update(check).digest()
  if(!timingSafeEqual(digest,Buffer.from(hash,'hex'))) return null
  const date=Number(p.get('auth_date'))
  if(!Number.isSafeInteger(date)||now-date>3600||date>now+30) return null
  try {
    const id=JSON.parse(p.get('user'))?.id
    return Number.isSafeInteger(id)&&id>0?id:null
  } catch {return null}
}

export function validBody(b){
  if(!b || typeof b!=='object' || Array.isArray(b)) return false
  const keys=Object.keys(b).sort().join(',')
  if(b.action==='state') return keys==='action,initData'
  if(['furnitureStart','start','appleStart','fridgeStart'].includes(b.action)||
    tripleGames.some(t=>t.start===b.action)) return keys==='action,expected,initData' &&
    Number.isInteger(b.expected)&&b.expected>=0&&b.expected<3
  const move=(b.action==='swap'||b.action==='transfer')
    ? keys==='action,initData,pos,round,target,version' &&
      (b.action==='swap'?adjacent:slots)(b.pos,b.target)
    : (b.action==='furnitureFlip'||b.action==='flip'||tripleGames.some(t=>t.pick===b.action)) && keys==='action,initData,pos,round,version' &&
    Number.isInteger(b.pos)&&b.pos>=0&&b.pos<(['flip','furnitureFlip'].includes(b.action)?12:24)
  return move && Number.isInteger(b.version)&&b.version>=0&&b.version<1000 &&
    typeof b.round==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b.round)
}
