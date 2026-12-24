import { useSyncExternalStore } from 'react'
import type { Quote } from '../../shared/bridge'

/** What is written to one bot and not sent yet; each bot keeps its own while another is open or the chat is closed. */
interface DraftContent {
  text: string
  examples?: string[]
  files: File[]
  quote: Quote | null
}

interface Draft extends DraftContent {
  saved: DraftContent[]
  fills: number // how often a text was put in the box from outside it: the box starts over with each
}

export type DraftChange = (current: Draft) => Partial<Draft>

export type Drafts = ReturnType<typeof createDrafts>

const EMPTY_DRAFT: Draft = { text: '', files: [], quote: null, fills: 0, saved: [] }

/**
 * Every bot's draft, kept above the chat so that closing the chat, as a phone does on its list, keeps it; outside React
 * state, and typed text tells no one: the box shows it already, and the chat reads it only when it puts a box up, so a
 * keystroke renders nothing around the box.
 */
export function createDrafts() {
  let drafts: Record<string, Draft> = {}
  const listeners = new Set<() => void>()
  return {
    of: (botId: string) => drafts[botId] ?? EMPTY_DRAFT,
    edit(botId: string, change: DraftChange) {
      const current = drafts[botId] ?? EMPTY_DRAFT
      const next = { ...current, ...change(current) }
      drafts = { ...drafts, [botId]: next }
      if (
        next.files === current.files &&
        next.quote === current.quote &&
        next.saved === current.saved &&
        next.fills === current.fills &&
        next.examples === current.examples
      )
        return
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function useDraft(drafts: Drafts, botId: string): Draft {
  return useSyncExternalStore(drafts.subscribe, () => drafts.of(botId))
}

const hasContent = (draft: DraftContent) => Boolean(draft.text || draft.files.length || draft.quote || draft.examples)

export const recoverReply =
  (reply: DraftContent): DraftChange =>
  (current) =>
    hasContent(current) ? { saved: [reply, ...current.saved] } : { ...reply, fills: current.fills + 1 }

export const switchDraft: DraftChange = ({ saved, fills, ...current }) => {
  const [next, ...others] = saved
  if (!next) return {}
  if (hasContent(current)) others.push(current)
  return { examples: undefined, ...next, saved: others, fills: fills + 1 }
}

export const dropQuotes =
  (seqs: number[]): DraftChange =>
  ({ quote, saved }) => {
    const removed = (value: Quote | null) => value && seqs.includes(value.seq)
    return {
      quote: removed(quote) ? null : quote,
      saved: saved.some((item) => removed(item.quote))
        ? saved.map((item) => (removed(item.quote) ? { ...item, quote: null } : item)).filter(hasContent)
        : saved,
    }
  }

/** Puts a text in the message box for the user to finish and send, in place of what was typed. */
export const fillWith =
  (text: string): DraftChange =>
  ({ fills }) => ({ text, examples: undefined, fills: fills + 1 })

/** A panel shortcut can suggest what to say without replacing an unfinished message. */
export const suggest =
  (examples: string[]): DraftChange =>
  ({ text, fills }) => ({ text: text || examples[0], examples, fills: fills + 1 })
