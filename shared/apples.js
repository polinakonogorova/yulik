// Food IDs follow the illustrations used in game two.
export const opening=[
  4,7,4,6,8,6,
  7,6,2,7,6,7,
  6,2,6,1,7,4,
  8,7,2,4,6,4,
  1,2,7,6,1,6,
  1,4,1,4,1,1,
  8,6,1,1,7,8,
  6,8,6,4,1,2
]
export function adjacent(i,j){
  return [i,j].every(x=>Number.isInteger(x)&&x>=0&&x<48) &&
    Math.abs(i%6-j%6)+Math.abs(Math.floor(i/6)-Math.floor(j/6))===1
}
export function matches(cells){
  const hit=new Set()
  for(let i=0;i<48;i++){
    for(const step of [1,6]){
      if(step===1?i%6>3:i>=36) continue
      if(cells[i]===cells[i+step]&&cells[i]===cells[i+2*step])
        hit.add(i).add(i+step).add(i+2*step)
    }
  }
  return hit
}
export function preview(board,i,j){
  if(!adjacent(i,j)||board[i]===board[j]) return null
  const cells=board.slice()
  cells[i]=board[j]
  cells[j]=board[i]
  const hit=matches(cells)
  return hit.size?{cells,hit}:null
}
export function hint(board){
  let fallback=null
  for(let i=0;i<48;i++) for(const j of [i+6,i+1]){
    const move=preview(board,i,j)
    if(!move) continue
    const pair=board[j]===6?[j,i]:[i,j]
    if([...move.hit].some(k=>move.cells[k]===6)) return pair
    fallback??=pair
  }
  return fallback
}
const draw=()=>[1,2,4,6,6,7,8][Math.floor(Math.random()*7)]
export function deal(attempt){
  if(!attempt) return opening.slice()
  for(let n=0;n<20;n++){
    const board=[]
    for(let i=0;i<48;i++){
      const allowed=[1,2,4,6,6,7,8].filter(x=>
        !(i%6>=2&&board[i-1]===x&&board[i-2]===x)&&
        !(i>=12&&board[i-6]===x&&board[i-12]===x))
      board.push(allowed[Math.floor(Math.random()*allowed.length)])
    }
    const pair=hint(board)
    if(pair&&board[pair[0]]===6) return board
  }
  return opening.slice()
}
export function swap(board,apples,i,j){
  const move=preview(board,i,j)
  if(!move) return null
  let {cells,hit}=move
  for(let wave=0;hit.size&&wave<32;wave++){
    for(const k of hit) if(cells[k]===6) apples++
    for(let col=0;col<6;col++){
      let dest=42+col
      for(let k=dest;k>=0;k-=6) if(!hit.has(k)){
        cells[dest]=cells[k]
        dest-=6
      }
      for(;dest>=0;dest-=6) cells[dest]=draw()
    }
    hit=matches(cells)
  }
  if(hit.size||!hint(cells)) cells=deal(1)
  return {cells,apples:Math.min(apples,12)}
}
