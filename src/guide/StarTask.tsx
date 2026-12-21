import { type MouseEvent, useState } from 'react'
import { REPOSITORY_URL } from '../../shared/appIdentity'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { Icon } from '../ui/Icon'
import star from './star.svg'

interface Props {
  hasOpenedRepository: boolean
  isOpening: boolean
  openRepository: () => Promise<void>
}

export function StarTask({ hasOpenedRepository, isOpening, openRepository }: Props) {
  const words = strings().guide.star
  const [error, setError] = useState('')
  const visit = async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    if (isOpening) return
    setError('')
    try {
      await openRepository()
    } catch (error) {
      setError(ipcErrorMessage(error))
    }
  }

  return (
    <article
      aria-labelledby="star-title"
      className="mt-4 flex items-center gap-3 rounded-xl bg-surface p-4.5 pl-3.5 shadow-card"
    >
      <img src={star} alt="" className="h-14 w-[58px] shrink-0" />
      <div className="min-w-0 flex-1 leading-normal" aria-live="polite" aria-atomic="true">
        <h3 className="flex flex-wrap items-center gap-2 text-md font-medium">
          <span id="star-title">{hasOpenedRepository ? words.thanks : words.title}</span>
          <span className="rounded-sm bg-warning/15 px-1.5 text-xs leading-5">{words.optional}</span>
        </h3>
        <p id="star-hint" className="mt-1 text-sm text-pretty text-soft">
          {hasOpenedRepository ? words.opened : words.hint}
        </p>
        {error && (
          <p role="alert" className="mt-1 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
      {hasOpenedRepository ? (
        <span className="flex shrink-0 items-center gap-1.5 px-1 text-sm text-soft">
          <span className="grid size-4.5 place-items-center rounded-full bg-ink text-canvas">
            <Icon name="check" size={13} />
          </span>
          {words.done}
        </span>
      ) : (
        <a
          href={REPOSITORY_URL}
          target="_blank"
          rel="noreferrer"
          aria-describedby="star-hint"
          aria-disabled={isOpening}
          onClick={visit}
          onAuxClick={(event) => {
            if (event.button === 1) void visit(event)
          }}
          className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium shadow-ring hover:shadow-card focus-visible:ring-2 focus-visible:ring-accent active:scale-97 aria-disabled:opacity-50"
        >
          {words.visit}
          <Icon name="arrowUpRight" size={16} />
        </a>
      )}
    </article>
  )
}
