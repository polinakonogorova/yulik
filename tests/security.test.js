import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {telegramId,validBody} from '../server/auth.js'
import handler from '../api/game.js'

test('Telegram identity requires a fresh signed payload and unique fields',()=>{
  const token='test-only'
  const user=JSON.stringify({id:42})
  const key=createHmac('sha256','WebAppData').update(token).digest()
  const hash=createHmac('sha256',key).update('auth_date=2000\nuser='+user).digest('hex')
  const raw=new URLSearchParams({user,hash,auth_date:'2000'}).toString()
  assert.equal(telegramId(raw,token,2020),42)
  for(const [data,secret,t] of [[raw,token,6000],[raw,token,1000],[raw,'other',2020],[raw+'&user=42',token,2020],['',token,2020]])
    assert.equal(telegramId(data,secret,t),null)
})
test('API rejects score fields and does not cache or accept unsigned rounds',async()=>{
  assert.equal(validBody({action:'start',initData:'',expected:0,score:1}),false)
  assert.equal(validBody({action:'state',initData:'',telegram_id:1}),false)
  const headers={}
  const res={setHeader(k,v){headers[k]=v},status(n){this.code=n;return this},json(b){this.body=b}}
  await handler({method:'POST',headers:{'content-type':'application/json'},body:{action:'state',initData:''}},res)
  assert.ok([401,503].includes(res.code))
  assert.match(headers['Cache-Control'],/no-store/)
})

test('Isolated PostgreSQL: permissions, redaction, retries, timer, best result and limit',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec(`
    CREATE TABLE polly_users(telegram_id bigint PRIMARY KEY, joined_at timestamptz);
    CREATE TABLE polly_games(day_no integer,game_type text,duration_seconds int,is_active boolean);
    INSERT INTO polly_users VALUES(1,now()),(2,now()),(3,now()-interval '3 days');
    INSERT INTO polly_games VALUES(1,'memory',60,true);
  `)
  for(const f of ['001_attempts','002_secure_memory'])
    await db.exec(readFileSync('db/'+f+'.sql','utf8'))
  await db.exec('SET ROLE yulik_api')
  await assert.rejects(db.query('SELECT * FROM public.polly_users'),/permission denied/)
  await assert.rejects(db.query('SELECT * FROM public.polly_attempts'),/permission denied/)
  const call=async(uid,action='state',expected=null,g={},pos=null)=>
    (await db.query('SELECT yulik_private.memory($1,$2,$3,$4,$5,$6) AS g',
      [uid,action,expected,g.round??null,g.version??null,pos])).rows[0].g
  assert.equal((await call(3)).error,'closed')
  assert.equal((await call(4)).error,'register')
  assert.equal((await call(1)).screen,'home')
  let g=await call(1,'start',0)
  assert.equal(g.attempts,1)
  assert.deepEqual(g.deck,Array(12).fill(null))
  assert.equal((await call(1,'start',0)).round,g.round)
  assert.equal((await call(2,'flip',null,g,0)).screen,'home')
  await db.exec('RESET ROLE')
  const deck=(await db.query('SELECT board FROM polly_attempts')).rows[0].board
  assert.equal(new Set(deck).size,6)
  await db.exec('SET ROLE yulik_api')
  const move=(s,i)=>call(1,'flip',null,s,i)
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const old=g
  g=await move(g,0)
  assert.equal(g.deck.filter(Boolean).length,1)
  await wait(160)
  const other=deck.findIndex(f=>f!==deck[0])
  assert.equal((await move(old,other)).version,1)
  g=await move(g,other)
  assert.equal(g.open.length,2)
  await wait(780)
  assert.deepEqual((await call(1)).deck,Array(12).fill(null))
  for(const face of new Set(deck)){
    for(const [i,x] of deck.entries()) if(face===x){
      await wait(165)
      g=await move(g,i)
    }
  }
  assert.equal(g.screen,'win')
  assert.ok(g.score>0&&g.score<60)
  assert.equal(g.best,g.score)
  assert.equal((await call(1,'start',0)).attempts,1)
  const best=g.best
  for(const n of [1,2]){
    g=await call(1,'start',n)
    assert.equal(g.attempts,n+1)
    await db.exec("RESET ROLE; UPDATE polly_attempts SET started_at=now()-interval '70 seconds',deadline=now()-interval '10 seconds' WHERE status='playing'; SET ROLE yulik_api")
    g=await call(1)
    assert.equal(g.screen,n===1?'timeout':'end')
  }
  assert.equal((await call(1,'start',3)).screen,'end')
  assert.equal(g.best,best)
  await db.exec('RESET ROLE')
  assert.equal((await db.query("SELECT count(*)::int AS n FROM polly_attempts WHERE board <> '[]'::jsonb")).rows[0].n,0)
  await db.exec('DELETE FROM polly_users WHERE telegram_id=1')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM polly_attempts')).rows[0].n,0)
})

test('Daily home, aggregate balance, zero-score win, exhausted attempts and no replay',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec(`
    CREATE TABLE polly_users(telegram_id bigint PRIMARY KEY, joined_at timestamptz);
    CREATE TABLE polly_games(day_no integer,game_type text,duration_seconds int,is_active boolean,title text,body text);
    INSERT INTO polly_users SELECT i,now() FROM generate_series(1,5) i;
    INSERT INTO polly_games SELECT i,'memory',60,true,'Day '||i,'About '||i FROM generate_series(1,7)i;
  `)
  for(const f of ['001_attempts','002_secure_memory','003_home'])
    await db.exec(readFileSync('db/'+f+'.sql','utf8'))
  await db.exec(`
    INSERT INTO polly_attempts(telegram_id,day_no,attempt_no,started_at,deadline,finished_at,status,score,board)
    VALUES(1,1,1,now()-interval '60 seconds',now(),now()-interval '23 seconds','won',23,'[]'),
      (2,1,1,now()-interval '60 seconds',now(),now()-interval '0.3 seconds','won',0,'[]'),
      (3,1,1,now()-interval '60 seconds',now(),now(),'timeout',0,'[]'),
      (4,1,3,now()-interval '60 seconds',now(),now(),'timeout',0,'[]');
    SET ROLE yulik_api;
  `)
  const call=async(id,action='state',expected=null)=>
    (await db.query('SELECT yulik_private.memory($1,$2,$3,NULL,NULL,NULL) AS g',[id,action,expected])).rows[0].g
  await assert.rejects(db.query("SELECT yulik_private.memory_round(1,'state',NULL,NULL,NULL,NULL)"),/permission denied/)
  for(const id of [1,2]){
    const g=await call(id)
    assert.equal(g.today.title,'Day 1')
    assert.equal(g.best,id===1?23:0)
    assert.equal(g.completed,true)
    assert.equal((await call(id,'start',1)).attempts,1)
  }
  assert.equal((await call(3,'start',1)).screen,'play')
  assert.equal((await call(4,'start',3)).screen,'end')
  assert.equal((await call(5,'start',0)).screen,'play')
  await db.exec(`RESET ROLE;
    UPDATE polly_users SET joined_at=date_trunc('day',now()-interval '12 hours','Europe/Moscow')-interval '1 day'
      WHERE telegram_id=1;
    SET ROLE yulik_api`)
  const next=await call(1)
  assert.equal(next.today.day_no,2)
  assert.equal(next.best,23)
  assert.equal(next.completed,false)
  assert.equal(next.available,false)
  assert.equal((await call(1,'start',0)).screen,'home')
})

test('Server uses the existing Neon owner connection only after Telegram validation',async t=>{
  const {neonConfig}=await import('@neondatabase/serverless')
  const original=neonConfig.fetchFunction
  const env=process.env
  t.after(()=>{neonConfig.fetchFunction=original;process.env=env})
  const token='local-fixture'
  const auth_date=String(Math.floor(Date.now()/1000))
  const user=JSON.stringify({id:42})
  const key=createHmac('sha256','WebAppData').update(token).digest()
  const hash=createHmac('sha256',key).update('auth_date='+auth_date+'\nuser='+user).digest('hex')
  const initData=new URLSearchParams({user,hash,auth_date}).toString()
  const url='postgresql://neondb_owner:fixture@ep-test.example.invalid/neondb'
  process.env={...env,TELEGRAM_BOT_TOKEN:token,DB:url}
  delete process.env.DATABASE_URL
  let calls=0
  neonConfig.fetchFunction=async(_url,opts)=>{
    calls++
    const {query,params}=JSON.parse(opts.body)
    assert.match(query,/yulik_private\.memory\(/)
    assert.equal(String(params[0]),'42')
    return Response.json({fields:[{name:'game',dataTypeID:3802}],rows:[[JSON.stringify({screen:'home',best:23})]]})
  }
  async function send(data){
    const res={setHeader(){},status(n){this.code=n;return this},json(b){this.body=b}}
    await handler({method:'POST',headers:{'content-type':'application/json'},body:{action:'state',initData:data}},res)
    return res
  }
  assert.equal((await send('')).code,401)
  assert.equal(calls,0)
  assert.equal((await send(initData)).body.best,23)
  process.env.DATABASE_URL=url
  process.env.DB='invalid'
  assert.equal((await send(initData)).code,200)
  process.env.DATABASE_URL=url.replace('neondb_owner','unrelated')
  assert.equal((await send(initData)).code,503)
  assert.equal(calls,2)
})

test('Seven days: authorization, tray, shelves, swaps, retries, best score and deadline',async t=>{
  const {neonConfig}=await import('@neondatabase/serverless')
  const original=neonConfig.fetchFunction
  const env=process.env
  const db=new PGlite()
  t.after(async()=>{neonConfig.fetchFunction=original;process.env=env;await db.close()})
  await db.exec(`
    CREATE TABLE polly_users(telegram_id bigint PRIMARY KEY, joined_at timestamptz);
    CREATE TABLE polly_games(day_no integer,game_type text,duration_seconds int,is_active boolean,title text,body text);
    INSERT INTO polly_users VALUES(42,now());
    INSERT INTO polly_games VALUES(1,'memory',60,true,'Day 1','About 1');
  `)
  for(const name of ['001_attempts','002_secure_memory','003_home'])
    await db.exec(readFileSync('db/'+name+'.sql','utf8'))
  await db.exec(`INSERT INTO polly_attempts(telegram_id,day_no,attempt_no,started_at,deadline,finished_at,status,score,board)
    VALUES(42,1,1,now()-interval '60 seconds',now(),now()-interval '23 seconds','won',23,'[]')`)
  const token='local-fixture'
  const auth_date=String(Math.floor(Date.now()/1000))
  const user=JSON.stringify({id:42})
  const key=createHmac('sha256','WebAppData').update(token).digest()
  const hash=createHmac('sha256',key).update('auth_date='+auth_date+'\nuser='+user).digest('hex')
  const initData=new URLSearchParams({user,hash,auth_date}).toString()
  process.env={...env,TELEGRAM_BOT_TOKEN:token,DATABASE_URL:'postgresql://neondb_owner:fixture@ep-test.example.invalid/neondb'}
  neonConfig.fetchFunction=async(_url,opts)=>{
    const body=JSON.parse(opts.body)
    const results=await db.transaction(async tx=>{
      const list=[]
      for(const {query,params} of body.queries??[body]){
        const {rows}=await tx.query(query,params)
        list.push({fields:[{name:'game',dataTypeID:3802}],rows:[[JSON.stringify(rows[0]?.game??null)]]})
      }
      return list
    })
    return Response.json(body.queries?{results}:results[0])
  }
  async function send(command){
    const res={setHeader(){},status(n){this.code=n;return this},json(b){this.body=b}}
    await handler({method:'POST',headers:{'content-type':'application/json'},body:{...command,initData}},res)
    assert.equal(res.code,200)
    return res.body
  }
  const retry=await send({action:'start',expected:1})
  assert.equal(retry.screen,'play')
  assert.equal(retry.attempts,2)
  assert.equal(retry.best,23)
  assert.equal((await send({action:'start',expected:1})).round,retry.round)
  const moved=await send({action:'flip',round:retry.round,version:0,pos:3})
  assert.deepEqual(moved.open,[3])
  assert.equal(moved.deck.filter(Boolean).length,1)
  await db.exec("UPDATE polly_attempts SET started_at=now()-interval '70 seconds',deadline=now()-interval '10 seconds' WHERE status='playing'")
  const timeout=await send({action:'state'})
  assert.equal(timeout.screen,'timeout')
  assert.equal(timeout.best,23)
  assert.equal((await send({action:'start',expected:2})).attempts,3)

  await db.exec(`INSERT INTO polly_games VALUES(2,'triple_match',60,true,'Day 2','About 2')`)
  const start2=expected=>send({action:'tripleStart',expected})
  assert.equal((await start2(0)).today.day_no,1)
  await db.exec(`UPDATE polly_users SET joined_at=now()-interval '24 hours'-
    CASE WHEN (now() AT TIME ZONE 'Europe/Moscow')::time<time '12:00' THEN interval '24 hours' ELSE interval '0' END`)
  let game=await start2(0)
  assert.equal(game.screen,'play')
  assert.equal((await start2(0)).round,game.round)
  const pick=async pos=>{
    await db.exec("UPDATE polly_attempts SET last_move=now()-interval '1 second' WHERE day_no=2 AND status='playing'")
    return game=await send({action:'pick',round:game.round,version:game.version,pos})
  }
  assert.equal(validBody({action:'pick',round:game.round,version:0,pos:24,initData}),false)
  assert.equal(validBody({action:'pick',round:game.round,version:0,pos:1,score:60,initData}),false)
  await pick(0)
  const stale=await send({action:'pick',round:game.round,version:0,pos:1})
  assert.deepEqual(stale.picked,[0])
  await pick(0)
  assert.deepEqual(game.picked,[0])
  for(const i of [1,2,3,4,10,21]) await pick(i)
  assert.equal(game.screen,'play') // seventh slot closed a triple
  assert.deepEqual((await send({action:'state'})).picked,game.picked)
  for(const i of [5,6,7]) await pick(i)
  assert.equal(game.screen,'timeout')
  assert.ok(game.frozen>0)
  game=await start2(1)
  for(const value of new Set(game.foods)){
    for(const [i,food] of game.foods.entries()) if(value===food) await pick(i)
  }
  assert.equal(game.screen,'win')
  assert.equal(game.best,23+game.score)
  assert.equal(game.completed,true)
  game=await start2(2)
  await db.exec("UPDATE polly_attempts SET started_at=now()-interval '70 seconds',deadline=now()-interval '10 seconds' WHERE status='playing'")
  await pick(0)
  assert.equal(game.screen,'end')
  assert.equal(game.picked.length,0)
  assert.equal((await start2(2)).screen,'end')

  const {opening,hint,matches}=await import('../shared/apples.js')
  const start3=expected=>send({action:'fridgeStart',expected})
  const baseScore=game.best
  await db.exec("INSERT INTO polly_games VALUES(3,'memory',60,true,'Day 3','About')")
  assert.equal((await start3(0)).today.day_no,2)
  await db.exec("UPDATE polly_users SET joined_at=joined_at-interval '24 hours'")
  game=await start3(0)
  assert.equal(game.cells.length,24)
  assert.equal((await start3(0)).round,game.round)
  const drag={action:'transfer',round:game.round,version:0,pos:7,target:1}
  assert.equal(validBody({...drag,initData,target:24}),false)
  assert.equal(validBody({...drag,initData,groups:7}),false)
  assert.equal((await send({...drag,target:0})).version,0)
  assert.equal((await send({...drag,pos:21})).version,0)
  for(const [pos,target] of [[7,1],[14,7],[4,14],[9,4],[16,9],[20,16],[22,20]]){
    await db.exec("UPDATE polly_attempts SET last_move=now()-interval '1 second' WHERE day_no=3")
    game=await send({...drag,pos,target,version:game.version})
    assert.equal(game.groups,game.version)
    assert.deepEqual((await send({action:'state'})).cells,game.cells)
    assert.deepEqual((await send(drag)).cells,game.cells)
  }
  assert.equal(game.screen,'win')
  assert.equal(game.best,baseScore+game.score)
  assert.ok(game.cells.every(x=>x===-1))
  const balance=game.best
  for(const expected of [1,2]){
    assert.equal((await start3(expected)).attempts,expected+1)
    await db.exec("UPDATE polly_attempts SET started_at=now()-interval '70 seconds',deadline=now()-interval '10 seconds' WHERE status='playing'")
    assert.equal((await send({action:'state'})).screen,expected===1?'timeout':'end')
  }
  assert.equal((await start3(2)).screen,'end')
  const start4=expected=>send({action:'appleStart',expected})
  await db.exec("INSERT INTO polly_games VALUES(4,'triple_match',60,true,'Day 4','About')")
  assert.equal((await start4(0)).today.day_no,3)
  await db.exec("UPDATE polly_users SET joined_at=joined_at-interval '24 hours'")
  assert.equal((await send({action:'state'})).available,true)
  game=await start4(0)
  assert.deepEqual(game.cells,opening)
  assert.equal((await start4(0)).round,game.round)
  const move={action:'swap',round:game.round,version:0,pos:7,target:13}
  assert.equal(validBody({...move,initData,apples:12}),false)
  assert.equal(validBody({...move,initData,pos:5,target:6}),false)
  assert.equal((await send({...move,pos:0,target:1})).version,0)
  game=await send(move)
  assert.ok(game.apples>=3)
  assert.deepEqual((await send(move)).cells,game.cells)
  assert.deepEqual((await send({action:'state'})).cells,game.cells)
  for(let n=0;n<100&&game.screen==='play';n++){
    assert.equal(matches(game.cells).size,0)
    const [pos,target]=hint(game.cells)
    await db.exec("UPDATE polly_attempts SET last_move=now()-interval '1 second' WHERE day_no=4")
    game=await send({...move,pos,target,version:game.version})
  }
  assert.equal(game.screen,'win')
  assert.equal(game.best,balance+game.score)
  assert.equal(game.apples,12)
  assert.equal((await send({action:'state'})).completed,true)
  for(const expected of [1,2]){
    assert.equal((await start4(expected)).attempts,expected+1)
    await db.exec("UPDATE polly_attempts SET started_at=now()-interval '70 seconds',deadline=now()-interval '10 seconds' WHERE status='playing'")
    assert.equal((await send({action:'state'})).screen,expected===1?'timeout':'end')
  }
  assert.equal((await start4(2)).screen,'end')

  const {cookies}=await import('../shared/triples.js')
  const start5=expected=>send({action:'cookieStart',expected})
  await db.exec("INSERT INTO polly_games VALUES(5,'memory',60,true,'Day 5','About')")
  assert.equal((await start5(0)).today.day_no,4)
  await db.exec("UPDATE polly_users SET joined_at=joined_at-interval '24 hours'")
  const day5=await send({action:'state'})
  assert.equal(day5.today.day_no,5)
  assert.equal(day5.available,true)
  game=await start5(0)
  assert.deepEqual(game.foods,cookies)
  assert.equal((await start5(0)).round,game.round)
  const cookiePick=async pos=>{
    await db.exec("UPDATE polly_attempts SET last_move=now()-interval '1 second' WHERE day_no=5 AND status='playing'")
    game=await send({action:'cookiePick',pos,version:game.version,round:game.round})
  }
  const first={action:'cookiePick',pos:0,version:0,round:game.round}
  assert.equal(validBody({...first,initData,pos:24}),false)
  assert.equal(validBody({...first,initData,score:60}),false)
  await cookiePick(0)
  assert.deepEqual((await send({...first,pos:1})).picked,[0])
  await cookiePick(0)
  assert.deepEqual((await send({action:'state'})).picked,[0])
  for(const i of [1,2,3,4,5,6]) await cookiePick(i)
  assert.equal(game.screen,'timeout')
  assert.ok(game.frozen>0)
  game=await start5(1)
  for(const type of new Set(game.foods))
    for(const [i,id] of game.foods.entries()) if(id===type) await cookiePick(i)
  assert.equal(game.screen,'win')
  assert.equal(game.best,day5.best+game.score)
  assert.equal((await send({action:'state'})).completed,true)
  game=await start5(2)
  await db.exec("UPDATE polly_attempts SET started_at=now()-interval '70 seconds',deadline=now()-interval '10 seconds' WHERE status='playing'")
  assert.equal((await send({action:'state'})).screen,'end')
  assert.equal((await start5(2)).screen,'end')

  const start6=expected=>send({action:'furnitureStart',expected})
  await db.exec("INSERT INTO polly_games VALUES(6,'triple_match',60,true,'Day 6','About')")
  assert.equal((await start6(0)).today.day_no,5)
  await db.exec("UPDATE polly_users SET joined_at=joined_at-interval '24 hours'")
  const day6=await send({action:'state'})
  assert.equal(day6.today.day_no,6)
  assert.equal(day6.available,true)
  game=await start6(0)
  assert.equal(game.screen,'play')
  assert.equal((await start6(0)).round,game.round)
  assert.deepEqual(game.deck,Array(12).fill(null))
  const {board}=(await db.query("SELECT board FROM polly_attempts WHERE day_no=6")).rows[0]
  assert.equal(new Set(board).size,6)
  const click={action:'furnitureFlip',pos:0,version:0,round:game.round}
  assert.equal(validBody({...click,initData,pos:12}),false)
  assert.equal(validBody({...click,initData,score:60}),false)
  const reveal=async pos=>{
    await db.exec("UPDATE polly_attempts SET last_move=now()-interval '1 second' WHERE day_no=6 AND status='playing'")
    game=await send({...click,pos,version:game.version})
  }
  await reveal(0)
  assert.equal(game.deck.filter(Boolean).length,1)
  assert.deepEqual((await send({...click,pos:1})).open,[0])
  await reveal(0)
  assert.equal(game.version,1)
  await reveal(board.findIndex(x=>x!==board[0]))
  assert.ok(game.hide>0)
  assert.equal(game.deck.filter(Boolean).length,2)
  await reveal(3)
  assert.equal(game.version,2)
  await db.exec("UPDATE polly_attempts SET hide_at=now()-interval '1 second' WHERE day_no=6")
  assert.equal((await send({action:'state'})).deck.filter(Boolean).length,0)
  for(const type of new Set(board)){
    await reveal(board.indexOf(type))
    await reveal(board.lastIndexOf(type))
    assert.deepEqual((await send({action:'state'})).found,game.found)
  }
  assert.equal(game.screen,'win')
  assert.equal(game.completed,true)
  assert.equal(game.best,day6.best+game.score)
  assert.equal(game.found.length,12)
  assert.equal(game.deck.filter(Boolean).length,0)
  for(const expected of [1,2]){
    assert.equal((await start6(expected)).attempts,expected+1)
    await db.exec("UPDATE polly_attempts SET started_at=now()-interval '70 seconds',deadline=now()-interval '10 seconds' WHERE status='playing'")
    assert.equal((await send({action:'state'})).screen,expected===1?'timeout':'end')
  }
  assert.equal((await start6(2)).screen,'end')

  const {feast}=await import('../shared/triples.js')
  const start7=expected=>send({action:'feastStart',expected})
  await db.exec("INSERT INTO polly_games VALUES(7,'memory',60,true,'Day 7','About')")
  assert.equal((await start7(0)).today.day_no,6)
  await db.exec("UPDATE polly_users SET joined_at=joined_at-interval '24 hours'")
  const day7=await send({action:'state'})
  assert.equal(day7.today.day_no,7)
  assert.equal(day7.available,true)
  game=await start7(0)
  assert.deepEqual(game.foods,feast)
  assert.equal((await start7(0)).round,game.round)
  const first7={action:'feastPick',pos:0,version:0,round:game.round}
  assert.equal(validBody({...first7,initData,pos:24}),false)
  assert.equal(validBody({...first7,initData,score:60}),false)
  const take=async pos=>{
    await db.exec("UPDATE polly_attempts SET last_move=now()-interval '1 second' WHERE day_no=7 AND status='playing'")
    game=await send({...first7,pos,round:game.round,version:game.version})
  }
  await take(0)
  assert.deepEqual((await send({...first7,pos:1})).picked,[0])
  await take(0)
  assert.deepEqual((await send({action:'state'})).picked,[0])
  for(const i of [1,2,3,4,5,6]) await take(i)
  assert.equal(game.screen,'timeout')
  assert.ok(game.frozen>0)
  game=await start7(1)
  for(const type of new Set(game.foods))
    for(const [i,id] of game.foods.entries()) if(id===type) await take(i)
  assert.equal(game.screen,'win')
  const total=day7.best+game.score
  assert.equal(game.best,total)
  assert.equal((await send({action:'state'})).completed,true)
  game=await start7(2)
  await db.exec("UPDATE polly_attempts SET started_at=now()-interval '70 seconds',deadline=now()-interval '10 seconds' WHERE status='playing'")
  assert.equal((await send({action:'state'})).screen,'end')
  assert.equal((await start7(2)).screen,'end')
  await db.exec("UPDATE polly_users SET joined_at=joined_at-interval '24 hours'")
  const afterWeek=await send({action:'state'})
  assert.equal(afterWeek.ended,true)
  assert.equal(afterWeek.available,false)
  assert.equal(afterWeek.best,total)
})
