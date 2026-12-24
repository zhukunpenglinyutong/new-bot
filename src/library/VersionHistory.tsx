import { use, useState } from 'react'
import type { LibraryVersion } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import type { Loaded } from '../ipcErrorMessage'
import { timeLabel } from '../timeLabel'
import { type DiffLine, lineDiff } from '../lineDiff'

interface Props {
  versions: Promise<Loaded<LibraryVersion[]>>
  botName: string
  onRestore: (content: string) => void
}

/** The versions of a file, newest first, and what the picked one changed from the one before it. */
export function VersionHistory({ versions, botName, onRestore }: Props) {
  const words = strings().library.versions
  const loaded = use(versions)
  const list = loaded.kind === 'loaded' ? loaded.value : []
  const [picked, setPicked] = useState(list.length - 1)
  if (loaded.kind === 'failed')
    return <p className="p-5 text-sm text-danger">{strings().library.failed(loaded.message)}</p>
  if (list.length === 0) return <p className="p-5 text-sm text-muted">{words.empty}</p>
  const version = list[picked]
  const previous = list[picked - 1]
  const diff = previous ? lineDiff(previous.content.split('\n'), version.content.split('\n')) : null
  return (
    <div className="flex min-h-0 flex-1">
      <section aria-label={words.number(picked + 1)} className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line pr-2 pl-5 text-sm">
          <span className="min-w-0 flex-1 truncate text-muted">
            {diff === null ? (
              words.first
            ) : diff.every((line) => line.kind === 'same') ? (
              words.same
            ) : (
              <Counts diff={diff} />
            )}
          </span>
          <button
            onClick={() => onRestore(version.content)}
            className="h-8 shrink-0 rounded-full bg-bubble px-3.5 text-sm"
          >
            {words.restore}
          </button>
        </header>
        <pre className="min-h-0 flex-1 overflow-auto py-3 font-mono text-xs leading-relaxed">
          {(diff ?? version.content.split('\n').map((text) => ({ kind: 'same' as const, text }))).map((line, index) => (
            <div
              key={index}
              data-kind={line.kind}
              className="px-5 break-words whitespace-pre-wrap data-[kind=added]:bg-added/10 data-[kind=removed]:bg-danger/10 data-[kind=removed]:text-danger data-[kind=same]:text-soft"
            >
              {{ same: '  ', added: '+ ', removed: '− ' }[line.kind]}
              {line.text}
            </div>
          ))}
        </pre>
      </section>
      <nav aria-label={words.list} className="w-[220px] shrink-0 overflow-y-auto border-l border-line p-1.5">
        {list
          .map((item, index) => ({ item, index }))
          .reverse()
          .map(({ item, index }) => (
            <button
              key={index}
              aria-current={index === picked}
              onClick={() => setPicked(index)}
              className="flex w-full flex-col gap-0.5 rounded-sm px-2.5 py-2 text-left aria-current:bg-hover"
            >
              <span className="text-sm">{words.number(index + 1)}</span>
              <span className="text-xs text-muted">
                {item.isByUser ? words.byUser : words.byBot(botName)} · {timeLabel(item.at)}
              </span>
            </button>
          ))}
      </nav>
    </div>
  )
}

function Counts({ diff }: { diff: DiffLine[] }) {
  const count = (kind: DiffLine['kind']) => diff.filter((line) => line.kind === kind).length
  return (
    <>
      <span className="text-added">+{count('added')}</span> <span className="text-danger">−{count('removed')}</span>
    </>
  )
}
