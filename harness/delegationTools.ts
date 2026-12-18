import os from 'node:os'
import { tool } from 'ai'
import { z } from 'zod'
import type { DelegationConfirmation } from '../shared/platform/delegation'
import { strings } from '../shared/strings'
import type { Task } from './types'

/** 平台任务独有的工具：share_file 把产出附回结论，confirm_with_sender 问发起方一句并等答复。
 * confirm_with_sender 是 harness 里第一个会等的工具：等待期间任务的超时计时暂停，超时与停止都会解除等待。 */

interface ConfirmationHooks {
  ask(delegationId: string, input: { question: string; options: string[] }): Promise<DelegationConfirmation>
  uploadFile(absolutePath: string, name: string): Promise<{ fileId: string } | null>
  /** 资料库相对路径 → 绝对路径（~ 开头的在上面就地展开）。 */
  resolvePath(path: string): string
  pauseTimeout(taskId: string): void
  resumeTimeout(taskId: string): void
}

export function createConfirmationTools(hooks: ConfirmationHooks) {
  const waiters = new Map<string, (confirmation: DelegationConfirmation | null) => void>()
  const resultFiles = new Map<string, string[]>() // per task: what share_file collected, for the conclusion

  /** 平台的 delegation.answered 事件落到这里：唤醒正在等的那个工具。 */
  function answered(confirmation: DelegationConfirmation) {
    const resolve = waiters.get(confirmation.id)
    if (!resolve) return
    waiters.delete(confirmation.id)
    resolve(confirmation)
  }

  /** 任务被停/被打断：等待不能吊住一次已经结束的运行。 */
  function cancelAll() {
    for (const resolve of waiters.values()) resolve(null)
    waiters.clear()
  }

  function tools(task: Task): Record<string, unknown> {
    if (task.source.kind !== 'platform') return {}
    const { delegationId } = task.source
    return {
      share_file: tool({
        description:
          '把一个本地文件（资料库相对路径，或 ~ 开头的绝对路径）作为这件平台委派的结果附件，结论会连同它一起回给发起方。',
        inputSchema: z.object({ path: z.string().min(1).describe('要上传的文件路径') }),
        execute: async ({ path: filePath }) => {
          const absolute = /^~(?=$|[\\/])/.test(filePath)
            ? os.homedir() + filePath.slice(1)
            : /^([A-Za-z]:)?[\\/]/.test(filePath)
              ? filePath
              : hooks.resolvePath(filePath)
          const name = filePath.split(/[\\/]/).at(-1) ?? filePath
          const uploaded = await hooks.uploadFile(absolute, name)
          if (!uploaded) throw new Error(strings().harness.platform.uploadFailed)
          const files = resultFiles.get(task.id) ?? []
          files.push(uploaded.fileId)
          resultFiles.set(task.id, files)
          return { shared: name, fileId: uploaded.fileId }
        },
      }),
      confirm_with_sender: tool({
        description:
          '问发起方一句要拿主意的问题（带 2–4 个可选回答，建议的排第一），等对方点了才继续。等不到（超时）会返回未答复：接着做能做的部分，把没定下来的写进结论。问答双方都看得到，不要用它传密钥。',
        inputSchema: z.object({
          question: z.string().min(1).max(200).describe('一句话说清要对方定什么'),
          options: z.array(z.string().min(1).max(100)).min(2).max(4).describe('可选回答，你建议的那个排第一'),
        }),
        execute: async ({ question, options }) => {
          const confirmation = await hooks.ask(delegationId, { question, options })
          hooks.pauseTimeout(task.id) // 等人的时间不算任务的账
          const answer = await new Promise<DelegationConfirmation | null>((resolve) => {
            let settled = false
            const timer = setTimeout(() => finish(null), waitMs(confirmation))
            const finish = (result: DelegationConfirmation | null) => {
              if (settled) return
              settled = true
              clearTimeout(timer)
              waiters.delete(confirmation.id)
              resolve(result)
            }
            waiters.set(confirmation.id, finish)
          }).finally(() => hooks.resumeTimeout(task.id))
          if (!answer?.answer) return { answered: '', note: strings().harness.platform.confirmTimeout }
          return { answered: answer.answer }
        },
      }),
    }
  }

  return {
    tools,
    answered,
    cancelAll,
    /** 结论回传时带上 share_file 收集的附件；拿走即清。 */
    takeFiles: (taskId: string) => {
      const files = resultFiles.get(taskId) ?? []
      resultFiles.delete(taskId)
      return files
    },
  }
}

/** 截止之后再宽限一秒才超时：两边钟有偏差时，服务端判「能答」的窗口和本地判「已超时」的窗口不差这一秒。 */
const waitMs = (confirmation: DelegationConfirmation) =>
  Math.max(1_000, Date.parse(confirmation.deadlineAt) + 1_000 - Date.now())
