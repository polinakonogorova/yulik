// Layout indexes are the Figma food assets. Eggs use both 4 and 5.
export const layout=[0,1,2,3,4,6,7,8,3,8,0,1,2,7,4,6,1,4,3,2,6,0,8,7]
// Day five uses eight cookie shapes in the order of the Figma components.
export const cookies=[0,5,2,1,3,7,6,4,1,4,0,5,2,6,3,7,5,3,1,2,7,0,4,6]
export function trayFor(foods,picked){
  const values=picked.map(i=>foods[i])
  return values.filter(food=>values.filter(x=>x===food).length<3)
}

// Layout and API commands follow the player's calendar day.
export const feast=[2,1,3,6,0,4,7,8,6,8,2,1,3,7,0,4,1,0,6,3,4,2,8,7]
export const tripleGames=[
  {day:2,foods:layout,start:'tripleStart',pick:'pick'},
  {day:5,foods:cookies,start:'cookieStart',pick:'cookiePick'},
  {day:7,foods:feast,start:'feastStart',pick:'feastPick'}
]
