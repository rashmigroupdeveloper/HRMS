// Linework behind the identity panels. Use no employee imagery in the shared directory.
export function EssContours() {
  return (
    <svg aria-hidden viewBox="0 0 480 180" preserveAspectRatio="none" className="ess-contours pointer-events-none absolute inset-y-0 right-0 hidden h-full w-2/3 text-gold" fill="none" stroke="currentColor" strokeWidth=".85">
      {Array.from({ length: 24 }, (_, i) => (
        <path key={i} d={`M0 ${200 - i * 4} C150 ${50 - i * 7} 220 ${320 - i * 6} 340 ${128 - i * 3} S480 ${i * 5} 530 ${i * 6}`} />
      ))}
    </svg>
  )
}
