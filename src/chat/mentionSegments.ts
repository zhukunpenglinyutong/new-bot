import { type Bot, botMentions } from '../../shared/bot'

type MentionSegment =
  | { kind: 'text'; start: number; text: string }
  | { kind: 'mention'; start: number; text: string; bot: Bot }

/** Splits text at each @name of a known bot: at the start or after whitespace; when one name starts another, the longer wins. */
export function mentionSegments(text: string, bots: Bot[]): MentionSegment[] {
  const segments: MentionSegment[] = []
  let end = 0
  for (const mention of botMentions(text, bots)) {
    const { bot, start } = mention
    if (start > end) segments.push({ kind: 'text', start: end, text: text.slice(end, start) })
    end = mention.end
    segments.push({ kind: 'mention', start, text: text.slice(start, end), bot })
  }
  return end < text.length ? [...segments, { kind: 'text', start: end, text: text.slice(end) }] : segments
}
