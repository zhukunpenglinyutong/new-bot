interface PromptDraft {
  text: string
  previous: string
}

export interface PromptDrafts {
  read: (botId: string) => PromptDraft | undefined
  change: (botId: string, draft: PromptDraft) => void
  clear: (botId: string, draft: PromptDraft) => void
}

export function createPromptDrafts(): PromptDrafts {
  const drafts = new Map<string, PromptDraft>()
  return {
    read: (botId) => drafts.get(botId),
    change(botId, draft) {
      drafts.set(botId, draft)
    },
    clear(botId, draft) {
      if (drafts.get(botId) === draft) drafts.delete(botId)
    },
  }
}
