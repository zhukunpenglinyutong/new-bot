import { tool } from 'ai'
import { z } from 'zod'
import type { HarnessEvent } from '../shared/bridge'
import { BotModelTarget, ModelChoice } from '../shared/modelServices'
import { strings } from '../shared/strings'
import { checkOwner } from './checkOwner'
import { patchFlow } from './flows'
import { patchRoutine } from './routines'
import type { ModelChoices } from './runModel'
import type { Store } from './store'
import { OptionalId } from './toolInputs'

const NEEDS_ID = 'target 是 routine 或 flow 时要填它的 id'
const MAX_NAMED = 30 // of the models an error lists: enough to spot the right name, short enough for an account with hundreds

interface ModelContext {
  botId: string
  store: Store
  emit: (event: HarnessEvent) => void
  choices: ModelChoices
  switchModel: (botId: string, target: BotModelTarget, choice: ModelChoice | undefined) => Promise<void>
}

/** Each bot switches its own models when asked in chat. The main bot can also switch those of the others. */
export function modelTools({ botId, store, emit, choices, switchModel }: ModelContext) {
  return {
    list_models: tool({
      description: '列出用户某个账号能用的模型（账号 id 见「模型」）。用户要换模型时，先用它查准模型名。',
      inputSchema: z.object({ accountId: z.string() }),
      execute: async ({ accountId }) => {
        checkAccount(choices, accountId)
        return { models: await choices.listModels(accountId) }
      },
    }),
    list_bot_models: tool({
      description:
        '查看团队里每个 Bot（含你自己）用什么模型：聊天、后台任务默认、每个例行任务和流程，带它们的 id。null 表示用主模型。',
      inputSchema: z.object({}),
      execute: async () => {
        const { roster, bots } = store.get()
        const listed = ({ id, name, model }: { id: string; name: string; model?: ModelChoice }) => ({
          id,
          name,
          model: model ?? null,
        })
        return roster
          .filter((id) => bots[id])
          .map((id) => ({
            mention: `[${bots[id].name}](bot:${id})`,
            chat: bots[id].model ?? null,
            tasks: bots[id].taskModel ?? null,
            routines: bots[id].routines.map(listed),
            flows: bots[id].flows.map(listed),
          }))
      },
    }),
    set_model: tool({
      description:
        '换模型，只在用户在聊天里要求时用。target=chat：聊天用的；tasks：后台任务默认用的（任务和它按的流程都没指定模型时用它）；routine：某个例行任务（填它的 id）；flow：按某个流程做的任务（填流程 id）。不填 model 就改回主模型。',
      inputSchema: z.object({
        botId: z.string().optional().describe('换别的 Bot 的才填它的 id，只有主 Bot 能填；不填就是你自己'),
        target: z.enum([...BotModelTarget.options, 'routine', 'flow']),
        id: OptionalId.describe('target 是 routine 或 flow 时填'),
        model: ModelChoice.optional().describe('账号 id（见「模型」）和 list_models 列出的模型名；不填就改回主模型'),
      }),
      execute: async ({ botId: owner = botId, target, id, model }) => {
        checkOwner(store, botId, owner, '换别的 Bot 的模型')
        switch (target) {
          case 'chat':
          case 'tasks':
            await switchModel(owner, target, model)
            return { ok: true }
          case 'routine':
          case 'flow':
            if (!id) throw new Error(NEEDS_ID)
            if (model) await checkModel(choices, model)
            if (target === 'routine') patchRoutine(store, emit, owner, id, { model })
            else patchFlow(store, emit, owner, id, { model })
            return { ok: true }
          default:
            return target satisfies never
        }
      },
    }),
  }
}

/** Throws, naming what there is, unless the account is connected and lists the model. */
export async function checkModel(choices: ModelChoices, choice: ModelChoice) {
  checkAccount(choices, choice.accountId)
  const models = await choices.listModels(choice.accountId)
  checkAccount(choices, choice.accountId)
  if (models.includes(choice.model)) return
  throw new Error(strings().harness.modelList.missingModel(choice.accountId, choice.model, models.slice(0, MAX_NAMED)))
}

function checkAccount(choices: ModelChoices, accountId: string) {
  const accounts = choices.accounts()
  if (accounts.some((account) => account.id === accountId)) return
  throw new Error(strings().harness.modelList.missingAccount(accountId, accounts))
}
