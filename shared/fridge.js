// Each group of three slots is a shelf. Zero is a carrot, -1 is empty.
export const shelves=[6,-1,6, 3,0,3, 4,6,4, 3,2,2, 0,0,4, 7,2,7, 1,1,7, -1,1,-1]
export function slots(i,j){
  return i!==j&&[i,j].every(x=>Number.isInteger(x)&&x>=0&&x<24)
}
export function transfer(board,i,j){
  if(!slots(i,j)||board[i]===-1||board[j]!==-1) return null
  const cells=board.slice()
  cells[j]=cells[i]
  cells[i]=-1
  const start=j-j%3
  const matched=cells[start]===cells[j]&&cells[start+1]===cells[j]&&cells[start+2]===cells[j]
  if(matched) cells.fill(-1,start,start+3)
  return {cells,matched,groups:7-cells.filter(x=>x!==-1).length/3}
}
export function suggestion(board){
  for(let i=0;i<24;i++){
    if(board[i]===-1) continue
    for(let j=0;j<24;j++) if(transfer(board,i,j)?.matched) return [i,j]
  }
  return []
}
