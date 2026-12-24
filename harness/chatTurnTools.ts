import type { Entry } from '../shared/bridge'
import { chatTools } from './chatTools'
import { collaborationIntent, collaborationRequests } from './collaborationIntent'
import { collaborationTools } from './collaborationTools'
import { dutyRequest, dutyTools } from './dutyTools'
import { historyTools } from './historyTools'
import { mcpChatTools } from './mcpTools'
import { modelTools } from './modelTools'
import type { ModelObject } from './runModel'
import { skillChatTools } from './skillTools'
import type { Skills } from './skills'

type ChatContext = Parameters<typeof chatTools>[0]
interface Options extends ChatContext {
  inputs: Entry[]
  main?: ModelObject
  signal?: AbortSignal
  isOkrOn: boolean
  skills: Skills
  mcpConfigured: string[]
  switchModel: Parameters<typeof modelTools>[0]['switchModel']
}

export function chatTurnTools(options: Options) {
  const { store, botId, emit, inputs, isOkrOn, skills, mcpConfigured, switchModel, limits, models, control } = options
  const state = store.get()
  const planning = state.bots[botId].duty.version ? undefined : dutyRequest(inputs)
  const requests = control || planning ? [] : collaborationRequests(store, botId, inputs)
  const intent = collaborationIntent(botId, requests)
  const chat = chatTools({ ...options, intent })
  const duty = dutyTools({ botId, store, emit, isOkrOn, isPlanningSelf: Boolean(planning) })
  const history = historyTools(store, limits, planning ? botId : undefined)
  if (requests.some((request) => request.isCancelled)) return { tools: history }
  if (planning)
    return { requiredAsk: planning, tools: { ...history, propose_duty: duty.propose_duty, ask_user: chat.ask_user } }
  const tools = {
    ...chat,
    ...modelTools({ botId, store, emit, choices: models, switchModel }),
    ...skillChatTools({ botId, store, skills }),
    ...duty,
    ...mcpChatTools({ botId, store, configured: mcpConfigured }),
    ...history,
    ...(!control &&
      collaborationTools({
        ...options,
        requests,
        main: options.main,
        signal: options.signal,
        silenceSeconds: limits.modelSilenceSeconds,
      })),
  }
  return { tools, requiredAsk: intent }
}
