// Layout indexes are the Figma food assets. Eggs use both 4 and 5.
export const layout=[0,1,2,3,4,6,7,8,3,8,0,1,2,7,4,6,1,4,3,2,6,0,8,7]
export function trayFor(foods,picked){
  const values=picked.map(i=>foods[i])
  return values.filter(food=>values.filter(x=>x===food).length<3)
}
