import { useId } from 'react'

// The empty portrait is a layered paper landscape. No generic face or remote image.
export function Sunrise() {
  const id = useId()
  return <svg viewBox="0 0 360 360" preserveAspectRatio="xMidYMid slice" aria-hidden className="ess-sunrise absolute inset-0 -z-10 size-full">
    <defs>
      <linearGradient id={id + "-sky"} x2="0" y2="1">
        <stop stopColor="#f9dd91"/><stop offset=".44" stopColor="#fff2cc"/><stop offset="1" stopColor="#ec9944"/>
      </linearGradient>
      <linearGradient id={id + "-sun"} x2="0" y2="1">
        <stop stopColor="#fffef3"/><stop offset="1" stopColor="#ffd760"/>
      </linearGradient>
      <pattern id={id + "-paper"} width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".55" fill="#fff8e0"/></pattern>
    </defs>
    <path fill={`url(#${id}-sky)`} d="M0 0h360v360H0z"/>
    <g className="ess-solar">
      <circle cx="226" cy="127" r="70" fill={`url(#${id}-sun)`}/>
      {[83,97,113].map(r => <circle key={r} cx="226" cy="127" r={r} fill="none" stroke="white" strokeOpacity=".55" strokeWidth=".8"/>)}
    </g>
    <g stroke="#5b462e" fill="none" strokeWidth="1.7" strokeLinecap="round" className="ess-flight">
      <path d="M82 102q7 -1 11 5q3 -7 12 -10M113 83q6 0 9 4q2 -5 8 -7M127 112q4 -1 7 3q2 -4 6 -5"/>
    </g>
    <path fill="#eab054" d="M0 112 39 119 75 137 97 133 117 140 135 137 186 154 221 148 256 132 269 134 315 112 360 100V360H0Z"/>
    <path fill="#c78339" d="M0 118Q44 124 77 148T171 167Q239 171 281 142L303 144 360 113V360H0Z"/>
    <path fill="#95542b" d="M0 148Q40 165 126 174T237 173T360 149V360H0Z"/>
    <path fill="#ffdc83" d="M0 179H360V300H0Z"/>
    <path d="M196 181h62m-55 4h40m-63 5h85m-64 6h35m-51 7h72m-42 8h33" stroke="#fff3c3" strokeWidth="2"/>
    <g className="ess-ridge">
      <path fill="#633e29" d="M-15 123Q55 147 87 173T176 196L126 203 214 222 370 199V370H-15Z"/>
      <path fill="#342d26" d="M-15 201Q112 248 242 197T378 147V370H-15Z"/>
      <path fill="#211f1d" d="M-15 214Q97 223 181 252T375 237V370H-15Z"/>
    </g>
    <path fill={`url(#${id}-paper)`} opacity=".16" d="M0 0h360v360H0z"/>
  </svg>
}
