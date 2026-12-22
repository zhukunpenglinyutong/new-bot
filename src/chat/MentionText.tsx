import type { Bot } from '../../shared/bot'
import { highlightTokensFor } from '../../shared/chatSearch'
import { HighlightText } from '../ui/HighlightText'
import { MentionChip } from './MentionChip'
import { mentionSegments } from './mentionSegments'

/** Sent text with each @name of a bot drawn as a chip, optionally highlighting matched search terms. */
export function MentionText({ text, bots, highlight }: { text: string; bots: Bot[]; highlight?: string }) {
  const tokens = highlight ? highlightTokensFor(text, highlight) : []
  return mentionSegments(text, bots).map((segment) =>
    segment.kind === 'text' ? (
      <HighlightText key={segment.start} text={segment.text} tokens={tokens} />
    ) : (
      <MentionChip key={segment.start} bot={segment.bot} />
    ),
  )
}
