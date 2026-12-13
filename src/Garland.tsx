// Anchor each bulb to the wire in percentages so only the wire stretches.
const lights = [
  [88, 4, -15], [55, 9.5, 16], [26, 16, -45],
  [17, 27, -58], [24, 39, -18], [13, 51, -64],
  [9, 64, -28], [20, 77, -48], [14, 89, -25]
]
const colors = ['#ffb521','#e55437','#50ab8b','#ffc436','#e85439','#6da3cf']

export function Garland(){
  return <div className="garland" aria-hidden="true">
    {[0,1].map(side=>
      <svg key={side} className="strand" focusable="false" stroke="#48372c" strokeLinecap="round" strokeLinejoin="round">
        <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M102 -2 Q97 2 88 4 Q75 8 55 9.5 Q35 11 26 16
            C5 27 30 32 24 39 C20 47 4 54 9 64 S27 78 14 89 Q6 97 -6 99"
            strokeWidth="1.8" vectorEffect="non-scaling-stroke" fill="none"/>
        </svg>
        {lights.map(([x,y,angle],i)=>
          <svg key={i} x={x+'%'} y={y+'%'} width="1" height="1" overflow="visible">
            <g transform={'rotate('+angle+')'} color={colors[(i+side*2)%colors.length]}>
              <g className="bulb">
                <circle className="aura" cy="15" r="20" fill="currentColor" stroke="none"/>
                <path d="M-3 6 Q-9 12 -5 19 C-2 26 4 25 6 18 Q8 11 3 6Z"
                  fill="currentColor" strokeWidth="1.6"/>
                <path d="M-3 12 Q-4 14 -3 16" stroke="#fff9dc" strokeWidth="2" fill="none"/>
                <path d="M-3.5 1 L3.5 1 L4 7 L-4 7Z" strokeWidth="1.4" fill="#43594a"/>
                <path d="M-1.6 3.4 H1" stroke="#a8b19a" strokeWidth="1"/>
              </g>
            </g>
          </svg>
        )}
      </svg>
    )}
  </div>
}
