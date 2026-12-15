import type { Mode } from './Code'
import { coords, fmt, guidePixel, hex, width, type Snapshot } from './protocol'

type Props = {
  state: Snapshot
  mode: Mode
  editingStride: boolean
  restart: () => void
}

// Follow the cursor so Back and manual seeks also update the hint.
export function Guide({ state: s, mode, editingStride, restart }: Props) {
  const { read, comparison } = s
  const store = s.writes.at(-1)
  const point = coords(guidePixel)

  function hint() {
    if (comparison) {
      const { experiment } = comparison
      const { writes, unique, overlaps } = experiment.stats
      if (unique === experiment.frame.length && writes === unique) {
        return (
          <>
            Every pixel was written once. Toggle <b>Pixel diff</b> to see which colors changed.
          </>
        )
      }
      if (experiment.stop !== 'EBREAK') return <>The experiment stopped before the frame finished.</>
      if (!writes) return <>The program exited without drawing. Check the stride bounds in harbor.c.</>
      return (
        <>
          {fmt(overlaps)} pixels still have multiple writes. Try setting stride to {width} before the
          load.
        </>
      )
    }
    if (s.running) return <>Drawing the {s.branch.toLowerCase()} frame…</>
    if (s.branch !== 'Original' && !s.stop)
      return (
        <>
          Press <b>Run</b> to continue the experiment.
        </>
      )
    if (read && mode === 'read' && s.time === read.id) {
      return (
        <>
          The CPU already read {read.value}. Choose <b>Before load</b> to change what it reads.
        </>
      )
    }
    if (read && s.time === read.id - 1) {
      return editingStride ? (
        <>
          Set <b>Value</b> to {width}, then choose <b>Fork &amp; run</b>.
        </>
      ) : (
        <>
          Open <b>stride</b> in the RAM panel. The next instruction reads it.
        </>
      )
    }
    if (s.pixel === guidePixel && store && s.time === store.id) {
      return (
        <>
          This store wrote {store.value} to {hex(store.addr)}. Use <b>Find stride read</b> to check the
          row spacing.
        </>
      )
    }
    if (s.pixel === guidePixel && store && s.writes.length === 1 && s.action === 'back') {
      return (
        <>
          Back restored index {s.selected}. Choose <b>Step</b> to execute the next instruction again.
        </>
      )
    }
    if (s.pixel === guidePixel && s.writes.length === 2 && store) {
      const [first] = s.writes
      return (
        <>
          Two writes to {point}, {fmt(store.id - first.id)} instructions apart. Select either row in{' '}
          <b>Write history</b>.
        </>
      )
    }
    return (
      <>
        The overlapping rows meet at {point}. <button onClick={restart}>Return to {point}</button>
      </>
    )
  }

  return (
    <aside className="guide" role="status">
      <strong>{comparison ? 'Result' : s.running ? 'Running' : 'Guide'}</strong>
      <span>{hint()}</span>
    </aside>
  )
}
