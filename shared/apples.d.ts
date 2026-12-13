export const opening:number[]
export function deal(attempt:number):number[]
export function adjacent(i:number,j:number):boolean
export function hint(board:number[]):number[]|null
export function preview(board:number[],i:number,j:number):{cells:number[],hit:Set<number>}|null
export function swap(board:number[],apples:number,i:number,j:number):{cells:number[],apples:number}|null
