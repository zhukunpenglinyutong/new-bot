export interface DiffLine {
  kind: 'same' | 'added' | 'removed'
  text: string
}

// past this many cells the table takes too long: the changed middle shows as all removed, then all added
const MAX_DIFF_CELLS = 4_000_000

export function lineDiff(old: string[], next: string[]): DiffLine[] {
  let start = 0
  while (start < old.length && start < next.length && old[start] === next[start]) start++
  let end = 0
  while (
    end < old.length - start &&
    end < next.length - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  )
    end++
  return [
    ...linesOf('same', old.slice(0, start)),
    ...changedMiddle(old.slice(start, old.length - end), next.slice(start, next.length - end)),
    ...linesOf('same', old.slice(old.length - end)),
  ]
}

function changedMiddle(old: string[], next: string[]): DiffLine[] {
  if (old.length * next.length > MAX_DIFF_CELLS) return [...linesOf('removed', old), ...linesOf('added', next)]
  // common[i * width + j]: how many lines old[i..] and next[j..] have in common, in order
  const width = next.length + 1
  const common = new Uint32Array((old.length + 1) * width)
  for (let i = old.length - 1; i >= 0; i--)
    for (let j = next.length - 1; j >= 0; j--)
      common[i * width + j] =
        old[i] === next[j]
          ? common[(i + 1) * width + j + 1] + 1
          : Math.max(common[(i + 1) * width + j], common[i * width + j + 1])
  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < old.length && j < next.length) {
    if (old[i] === next[j]) {
      lines.push({ kind: 'same', text: old[i] })
      i++
      j++
    } else if (common[(i + 1) * width + j] >= common[i * width + j + 1]) {
      lines.push({ kind: 'removed', text: old[i] })
      i++
    } else {
      lines.push({ kind: 'added', text: next[j] })
      j++
    }
  }
  return [...lines, ...linesOf('removed', old.slice(i)), ...linesOf('added', next.slice(j))]
}

const linesOf = (kind: DiffLine['kind'], texts: string[]): DiffLine[] => texts.map((text) => ({ kind, text }))
