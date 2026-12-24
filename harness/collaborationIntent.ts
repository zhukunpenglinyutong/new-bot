import type { Entry } from '../shared/bridge'
import { strings } from '../shared/strings'
import type { HarnessState } from './types'

const compactName = (name: string) => name.normalize('NFKC').replace(/\s+/gu, '').toLowerCase()

export function namedRecipients(state: HarnessState, botId: string, text: string) {
  const normalized = compactName(text)
  return state.roster.filter(
    (id) => id !== botId && state.bots[id]?.name && normalized.includes(compactName(state.bots[id].name)),
  )
}

export function releaseVersion(text: string) {
  const version =
    /(?:^|[^\d.])(v?\d+\.\d+(?:\.\d+)+)(?=\s*(?:版本)?(?:正式)?(?:发布|发版|is (?:released|published)))/iu.exec(text)
  return version?.[1]
}

export function collaborationIntent(state: HarnessState, botId: string, inputs: Entry[]) {
  const users = inputs.filter((entry) => entry.kind === 'user' && !entry.miniApp?.isSentByApp && !entry.appliedToTask)
  if (users.length !== 1 || users[0].kind !== 'user') return
  const text = users[0].text.trim()
  if (!text || /[?？]|(?:不要|不用|别|暂不|先不)(?:再)?(?:改|更新|安排|派|交给|让)|\b(?:don't|do not)\b/iu.test(text))
    return
  if (
    /^(?:请|帮我)?(?:解释|查一下|看看|回顾|说说|复盘|为什么|怎么|如何|是否)|^(?:explain|why|how|did|has|check)\b/iu.test(
      text,
    )
  )
    return
  const recipients = namedRecipients(state, botId, text)
  const future = /以后|今后|每次|后续|长期|从现在起|going forward|from now on|every (?:time|release)/iu.test(text)
  const transfer = /交给|交接|负责|由|每次.{0,15}让|\b(?:delegate|assign|hand off)\b/iu.test(text)
  const change =
    /(?:更新|改|调整|补充|加入|写进|写入).{0,25}流程|流程.{0,16}(?:改|更新|调整|补充)|\b(?:update|change|edit)\b.{0,40}\b(?:flow|workflow)s?\b/iu.test(
      text,
    )
  const flow = recipients.length > 0 && ((future && transfer) || change)
  const both =
    flow &&
    /(?:双方|两边|各自).{0,12}流程|流程.{0,12}(?:双方|两边)|(?:不是|不再由?)(?:咱们|我们|你们)|both (?:work)?flows/iu.test(
      text,
    )
  const followUp =
    /(?:等|待|一旦).{0,70}(?:\d+\.\d+|任务|版本).{0,30}(?:发布|发版|完成|结束|成功)(?:后|了|时|就|再)|(?:once|after) .{0,70}(?:released|published|task (?:finishes|succeeds|completes))/iu.test(
      text,
    ) || Boolean(releaseVersion(text) && /(?:发布|发版)(?:后|了|时|就|再)/u.test(text))
  if (!flow && !followUp) return
  const hasImmediateWork = /现在先|先帮我|现在.{0,16}(?:检查|核对|整理|删除|删掉)|立即|right now/iu.test(text)
  const expected = [...(flow ? ['request_flow_change'] : []), ...(followUp ? ['request_follow_up'] : [])]
  const reminder = `用户要求交接。请调用 ${expected.join(' 和 ')} 出卡，双方流程一起改用 own，缺信息才调用 ask_user。临时派单和口头承诺无法完成交接。独立即时工作请在出卡前或同一步安排。`
  const issued = new Set<string>()
  return {
    flow,
    both,
    followUp,
    blocksTask(target: string) {
      if (recipients.includes(target)) return true
      return followUp && !(hasImmediateWork && botId === target && recipients.length)
    },
    reminder,
    missing: strings().harness.collaboration.missing,
    receipt: () => (issued.size ? strings().harness.collaboration.receipt : undefined),
    accepts(name: string, output: unknown) {
      if (!expected.includes(name) || !output || typeof output !== 'object' || !('status' in output)) return false
      issued.add(name)
      return expected.every((tool) => issued.has(tool))
    },
  }
}
