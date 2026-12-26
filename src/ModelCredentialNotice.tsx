import { useState } from 'react'
import type { CredentialIssue } from '../shared/modelServices'
import { strings } from '../shared/strings'
import { Button, PrimaryButton } from './ui/Button'

interface Props {
  issue: CredentialIssue
  hasFallback: boolean
  onReconfigure: () => void
}

export function ModelCredentialNotice({ issue, hasFallback, onReconfigure }: Props) {
  const words = strings().models.credentials
  const [isExpanded, setIsExpanded] = useState(false)
  return (
    <section className="rounded-xl border border-line bg-surface p-5 text-sm leading-relaxed text-soft">
      <h3 className="text-lg font-semibold text-ink">{words[issue]}</h3>
      <p className="mt-2">{issue === 'unreadable' ? words.unreadableHint : words.damagedHint}</p>
      {hasFallback && <p className="mt-2">{words.fallback}</p>}
      <div className="mt-4 text-ink">
        {issue === 'damaged' ? (
          <PrimaryButton onClick={onReconfigure}>{words.reconfigure}</PrimaryButton>
        ) : (
          <Button aria-expanded={isExpanded} onClick={() => setIsExpanded(!isExpanded)}>
            {isExpanded ? words.hideSteps : words.showSteps}
          </Button>
        )}
      </div>
      {isExpanded && (
        <>
          <ol className="mt-4 list-decimal space-y-2 pl-5">
            {words.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="mt-3 font-medium text-ink">{words.privacy}</p>
        </>
      )}
    </section>
  )
}
