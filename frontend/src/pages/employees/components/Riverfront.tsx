// A decorative riverside skyline. All coordinates are local to the illustration.
export function Riverfront() {
  return (
    <svg aria-hidden className="profile-river" viewBox="0 0 780 264" preserveAspectRatio="xMaxYMid slice" fill="none">
      <defs>
        <linearGradient id="river-sky" x2="0" y2="1">
          <stop stopColor="#ffc768" /><stop offset=".7" stopColor="#fff1bc" /><stop offset="1" stopColor="#e79842" />
        </linearGradient>
        <linearGradient id="river-water" x2="0" y2="1">
          <stop stopColor="#e7ab57" /><stop offset="1" stopColor="#6c6050" />
        </linearGradient>
        <pattern id="river-grain" width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".55" fill="#fff" />
        </pattern>
      </defs>
      <path fill="url(#river-sky)" d="M0 0h780v264H0z" />
      <g className="river-sun" fill="#fff9da">
        <circle cx="546" cy="114" r="90" opacity=".17" />
        <circle cx="546" cy="114" r="73" opacity=".26" />
        <circle cx="546" cy="114" r="55" />
      </g>
      <path fill="#f6bf71" d="M0 108Q102 80 206 132T409 143Q470 117 581 154T780 101V210H0Z" />
      <g fill="#bf8449" opacity=".72">
        {Array.from({ length: 56 }, (_, i) => {
          const height = 9 + (i * 47) % 29
          return <rect key={i} x={i * 14} y={193 - height} width={9 + (i * 7) % 10} height={height} />
        })}
        <path d="M702 183v-49h5v-10h4v10h5v49m13 0v-45h17v45m-370 0v-52h16v52m-40 0v-36h18v36" />
      </g>
      <path fill="#875334" d="M0 173L217 151L322 163L371 187L494 181L617 190L780 172V207H0Z" />
      <path fill="url(#river-water)" d="M0 194h780v70H0z" />
      <g className="river-glints" stroke="#ffe39a" strokeWidth="2" strokeLinecap="round">
        {Array.from({ length: 18 }, (_, i) => <path key={i} d={`M${495 + (i * 19) % 64} ${198 + i * 3.7}h${9 + i * 13 % 54}`} />)}
      </g>
      <g stroke="#363333">
        {[348, 653].map(x => (
          <g key={x} transform={`translate(${x} 0)`}>
            {Array.from({ length: 10 }, (_, i) => (
              <path key={i} strokeWidth="1.05" d={`M0 ${53 + i * 7}L${140 - 12 * i} 149M0 ${53 + i * 7}L${-140 + 12 * i} 149`} />
            ))}
            <path fill="#373332" d="M-2 40H2L5 196H-5Z" />
            <path strokeWidth="3" d="M-10 195h20" />
          </g>
        ))}
        <path strokeWidth="6" d="M190 151H780" />
        <path strokeWidth="1" d="M190 146H780" />
      </g>
      <g className="river-birds" stroke="#574632" strokeWidth="1.6" strokeLinecap="round">
        <path d="M431 64q7-1 11 5q3-8 12-10m-2 24q5-2 9 3q3-6 9-6m-54 3q5 0 7 4q3-6 10-7" />
      </g>
      <g transform="translate(-116 -8)" fill="#353534">
        <g className="river-boat">
        <path d="M575 223q30 5 67-2l-10 8h-47zm13 0v-9h36v9zm-3-10l6-3h30l7 3z" />
        <path d="M594 218h24" stroke="#ffda88" strokeDasharray="4 2" strokeWidth="4" />
        </g>
      </g>
      <path fill="#272827" d="M0 104Q125 92 202 148T323 194Q380 208 438 264H0ZM780 202Q682 217 622 264H780Z" />
      <path fill="url(#river-grain)" opacity=".19" d="M0 0h780v264H0z" />
    </svg>
  )
}
