import type { AppBridge, HarnessEvent, PanelData } from '../../shared/bridge'
import type { Collaboration } from '../../shared/collaboration'
import { newId } from '../../shared/newId'
import { strings } from '../../shared/strings'

export function demoCollaborations(panels: Map<string, PanelData>, emit: (event: HarnessEvent) => void) {
  const words = strings().collaboration.demo
  let items: Collaboration[] = []
  const notify = (from: string, to: string) => {
    emit({ kind: 'collaborations', botId: from })
    emit({ kind: 'collaborations', botId: to })
  }
  const bridge: Pick<AppBridge, 'collaborations' | 'answerCollaboration'> = {
    collaborations: async (id) => items.filter((item) => item.from === id || item.to === id),
    async answerCollaboration(from, id, isAccepted, status) {
      const item = items.find((entry) => entry.id === id && entry.from === from)
      if (item?.status !== status) throw new Error(strings().harness.collaboration.stale)
      if (item.kind === 'flow-change' && isAccepted && item.after) {
        const { after } = item
        const panel = panels.get(item.to)
        if (!panel) return
        const flows = panel.flows.map((flow) => (flow.id === after.id ? after : flow))
        panels.set(item.to, { ...panel, flows })
        emit({ kind: 'flows', botId: item.to, flows })
      }
      items = items.map((entry): Collaboration => {
        if (entry.id !== id) return entry
        const updatedAt = Date.now()
        if (entry.kind === 'flow-change') return { ...entry, updatedAt, status: isAccepted ? 'applied' : 'declined' }
        return {
          ...entry,
          updatedAt,
          status: isAccepted ? 'waiting' : entry.status === 'waiting' ? 'cancelled' : 'declined',
        }
      })
      notify(from, item.to)
    },
  }
  return {
    bridge,
    offer(from: string, sourceSeq: number) {
      const to = 'release'
      const before = panels.get(to)?.flows[0]
      if (!before || from === to) return
      const now = Date.now()
      const base = { from, to, sourceSeq, createdAt: now, updatedAt: now, status: 'pending' } as const
      const after = { ...before, updatedAt: now, steps: [...before.steps, words.request] }
      items = [
        { ...base, kind: 'flow-change', id: newId('c'), flowName: before.name, request: words.request, before, after },
        {
          ...base,
          kind: 'follow-up',
          id: newId('c'),
          title: words.title,
          request: words.followUp,
          condition: { kind: 'github-release', repository: 'demo/example', tag: 'v1.0.3' },
        },
        ...items,
      ]
      notify(from, to)
      return words.reply
    },
  }
}
