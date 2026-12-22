import { Fragment } from 'react'
import { highlightParts } from '../../shared/chatSearch'

/** Splits plain text into runs with yellow `<mark data-search-match>` around matched search tokens. */
export function HighlightText({ text, tokens }: { text: string; tokens: readonly string[] }) {
  if (tokens.length === 0) return text
  return highlightParts(text, tokens).map((part, index) =>
    part.marked ? (
      <mark key={index} data-search-match="">
        {part.text}
      </mark>
    ) : (
      <Fragment key={index}>{part.text}</Fragment>
    ),
  )
}
