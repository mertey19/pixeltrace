const glyphs: Record<string, number[]> = {
  P: [30, 17, 17, 30, 16, 16, 16],
  I: [31, 4, 4, 4, 4, 4, 31],
  X: [17, 17, 10, 4, 10, 17, 17],
  E: [31, 16, 16, 30, 16, 16, 31],
  L: [16, 16, 16, 16, 16, 16, 31],
  T: [31, 4, 4, 4, 4, 4, 4],
  R: [30, 17, 17, 30, 20, 18, 17],
  A: [14, 17, 17, 31, 17, 17, 17],
  C: [15, 16, 16, 16, 16, 16, 15],
}
function Wordmark() {
  return (
    <svg className="wordmark" viewBox="0 0 61 7" fill="currentColor" shapeRendering="crispEdges">
      {[...'PIXELTRACE'].map((letter, index) => (
        <g key={index} transform={`translate(${index * 6 + (index > 4 ? 2 : 0)} 0)`}>
          {glyphs[letter].map((row, y) =>
            Array.from({ length: 5 }, (_, x) =>
              row & (16 >> x) ? <rect key={x} x={x} y={y} width="1" height="1" /> : null,
            ),
          )}
        </g>
      ))}
    </svg>
  )
}

export function Brand() {
  return (
    <div className="logo" aria-label="PixelTrace">
      <svg className="tower" viewBox="0 0 24 22" shapeRendering="crispEdges">
        <path fill="#ffb947" d="M2 6h6v2H2zm14 0h6v2h-6zm-6-1h4v4h-4z" />
        <path fill="#ff7a6e" d="M11 0h2v2h2v2h2v1H7V4h2V2h2zM8 13h8v4H8z" />
        <path fill="#ffecc4" d="M6 9h12v2H6zM9 11h6v2H9zm-2 6h10v4H7z" />
        <path fill="#8ae7d2" d="M4 20h16v2H4z" />
      </svg>

      <Wordmark />
    </div>
  )
}
