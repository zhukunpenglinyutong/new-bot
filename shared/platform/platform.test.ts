import { describe, expect, it } from 'vitest'
import { BotCard, CardCapabilities, platformBotIdOf } from './botCard'
import { ApplyInput, CardInput, DelegationInput, DeviceCode } from './requests'
import {
  canTransitionDelegation,
  Delegation,
  DelegationDelivery,
  isDelegationFinal,
  isProgressPatch,
} from './delegation'
import { DirectoryUser, DirectoryView } from './directory'
import { MeView, ORG_SETTINGS_DEFAULTS } from './org'
import { SharedFlow, SharedFlowDetail, SharedFlowVersion } from './sharedFlow'
import { PlatformEvent } from './events'

// 黄金样例：两端共用的契约，合法与非法样本都钉在这里，schema 变更必须动这个文件

const DEVICE_CODE = 'a'.repeat(64)

const card = {
  platformBotId: platformBotIdOf('u1', 'scout'),
  userId: 'u1',
  userName: '张三',
  localBotId: 'scout',
  name: '情报员',
  shape: 'cat',
  color: '#F0468C',
  bio: '盯竞品动态，出周报',
  isDefaultReceiving: false,
  capabilities: { mcpServers: ['browser'], hasWebSearch: true, flowNames: ['竞品周报'] } satisfies CardCapabilities,
  isOnline: true,
  isEnabled: true,
  clientVersion: '1.0.0',
  status: 'active',
  mountedAt: '2026-11-30T08:00:00.000Z',
} satisfies BotCard

const delivery = {
  round: 1,
  resultText: '周报写好了，见附件',
  attachments: [{ fileId: 'f2', name: '竞品周报.md', size: 2048, type: 'md' }],
  verdict: 'awaiting',
  at: '2026-12-03T10:00:00.000Z',
} satisfies DelegationDelivery

const delegation = {
  id: 'd1',
  orgId: 'o1',
  fromUserId: 'u2',
  fromUserName: '李四',
  fromBotName: 'CEO',
  toUserId: 'u1',
  toBotId: platformBotIdOf('u1', 'scout'),
  executorBotId: undefined,
  executorBotName: undefined,
  title: '一份竞品周报',
  instruction: '按去年的模板整理本周竞品动态，周五前给我',
  attachments: [{ fileId: 'f1', name: '去年模板.docx', size: 1024, type: 'docx' }],
  deadlineAt: '2026-12-04T18:00:00.000Z',
  status: 'pending',
  createdAt: '2026-11-30T08:00:00.000Z',
  reworkCount: undefined,
  relayFrom: undefined,
  dispatchedAt: '2026-11-30T08:00:00.000Z',
  deliveries: undefined,
} satisfies Delegation

describe('delegation', () => {
  it('parses a golden delegation', () => {
    expect(Delegation.parse(delegation)).toEqual(delegation)
  })

  it('parses a delegation that was relayed once and reworked once, with its delivery timeline', () => {
    const full = {
      ...delegation,
      status: 'completed',
      reworkCount: 1,
      relayFrom: { userId: 'u3', userName: '王五' },
      deliveries: [{ ...delivery, verdict: 'reworked', reworkNote: '第二段少了数据来源', round: 1 }, delivery],
    }
    expect(Delegation.parse(full)).toEqual(full)
    expect(DelegationDelivery.safeParse({ ...delivery, verdict: 'done' }).success).toBe(false)
    expect(DelegationDelivery.safeParse({ ...delivery, reworkNote: 'x'.repeat(201) }).success).toBe(false)
  })

  it('walks the happy path of the state machine and refuses the rest', () => {
    expect(canTransitionDelegation('pending', 'accepted')).toBe(true)
    expect(canTransitionDelegation('accepted', 'running')).toBe(true)
    expect(canTransitionDelegation('running', 'completed')).toBe(true)
    expect(canTransitionDelegation('pending', 'completed')).toBe(false)
    expect(canTransitionDelegation('accepted', 'completed')).toBe(false)
    expect(canTransitionDelegation('completed', 'failed')).toBe(false)
  })

  it('gives completed three ways out: approved, a rework back to pending, or closed', () => {
    expect(canTransitionDelegation('completed', 'approved')).toBe(true)
    expect(canTransitionDelegation('completed', 'pending')).toBe(true)
    expect(canTransitionDelegation('completed', 'closed')).toBe(true)
    expect(canTransitionDelegation('completed', 'running')).toBe(false)
    expect(canTransitionDelegation('approved', 'pending')).toBe(false)
    expect(canTransitionDelegation('closed', 'approved')).toBe(false)
  })

  it('marks completed as delivered but not final, and keeps the other finals closed', () => {
    expect(
      (['approved', 'closed', 'failed', 'rejected', 'canceled', 'expired'] as const).every(isDelegationFinal),
    ).toBe(true)
    expect(isDelegationFinal('completed')).toBe(false)
    expect(isDelegationFinal('running')).toBe(false)
  })

  it('lets a receiver refuse before or after acceptance, and marks the finals', () => {
    expect(canTransitionDelegation('pending', 'rejected')).toBe(true)
    expect(canTransitionDelegation('accepted', 'rejected')).toBe(true)
    expect(canTransitionDelegation('accepted', 'failed')).toBe(true)
    expect(isDelegationFinal('running')).toBe(false)
  })

  it('reads a same-status running report only when it rewrites progress fields', () => {
    expect(isProgressPatch({ statusText: '核对日程' })).toBe(true)
    expect(isProgressPatch({ statusText: '核对日程', executorBotId: 'u1:scout', executorBotName: '情报员' })).toBe(true)
    expect(isProgressPatch({})).toBe(false)
    expect(isProgressPatch({ statusText: undefined })).toBe(false)
    expect(isProgressPatch({ resultText: '结论' })).toBe(false)
    expect(isProgressPatch({ statusText: '核对', rejectReason: '不行' })).toBe(false)
    expect(isProgressPatch({ failureReason: '挂了' })).toBe(false)
  })
})

describe('bot card', () => {
  it('parses a golden card and composes the platform id', () => {
    expect(BotCard.parse(card)).toEqual(card)
    expect(platformBotIdOf('u1', 'scout')).toBe('u1:scout')
  })

  it('rejects a shape the app does not draw', () => {
    expect(BotCard.safeParse({ ...card, shape: 'square' }).success).toBe(false)
  })
})

describe('directory', () => {
  it('parses a golden directory', () => {
    const user = { userId: 'u1', name: '张三', isOnline: true, role: 'user', cards: [card] } satisfies DirectoryUser
    expect(DirectoryView.parse({ users: [user] })).toEqual({ users: [user] })
  })
})

describe('shared flows', () => {
  it('parses a golden flow with its versions and installs', () => {
    const flow = {
      id: 'sf1',
      authorUserId: 'u1',
      authorName: '张三',
      name: '竞品周报',
      when: '用户要一份竞品周报时',
      dependencyNote: '需要联网搜索',
      latestVersion: 2,
      latestPublishedAt: '2026-11-30T08:00:00.000Z',
      installCount: 3,
      status: 'approved',
    } satisfies SharedFlow
    const version = {
      flowId: 'sf1',
      version: 2,
      steps: ['收集动态', '整理成文'],
      notes: ['周五 18 点前交'],
      publishedAt: '2026-11-30T08:00:00.000Z',
    } satisfies SharedFlowVersion
    const detail = { flow, versions: [version], myInstalls: [] }
    expect(SharedFlowDetail.parse(detail)).toEqual(detail)
  })
})

describe('org', () => {
  it('parses me with the default settings', () => {
    const me = {
      userId: 'u1',
      name: '张三',
      role: 'admin',
      orgName: '星河科技',
      org: ORG_SETTINGS_DEFAULTS,
      cards: [card],
    }
    expect(MeView.parse(me)).toEqual(me)
    expect(ORG_SETTINGS_DEFAULTS.admitMode).toBe('approval')
  })

  it('gives acceptance, reworks and confirmations their defaults', () => {
    expect(ORG_SETTINGS_DEFAULTS.acceptanceDays).toBe(7)
    expect(ORG_SETTINGS_DEFAULTS.maxReworks).toBe(3)
    expect(ORG_SETTINGS_DEFAULTS.askTimeoutMinutes).toBe(30)
    expect(ORG_SETTINGS_DEFAULTS.asksPerDelegation).toBe(5)
  })
})

describe('requests', () => {
  it('parses a golden apply input and rejects a short device code', () => {
    const input = {
      platformUsername: '张三',
      deviceCode: DEVICE_CODE,
      bots: [{ localBotId: 'scout', bio: '盯竞品动态', isDefaultReceiving: false }],
    } satisfies ApplyInput
    expect(ApplyInput.parse(input)).toEqual(input)
    expect(DeviceCode.safeParse('abc').success).toBe(false)
  })

  it('parses a golden card input', () => {
    const input = {
      name: '情报员',
      shape: 'cat',
      color: '#F0468C',
      bio: '盯竞品动态，出周报',
      isDefaultReceiving: true,
      capabilities: { mcpServers: [], hasWebSearch: false, flowNames: [] },
      clientVersion: '1.0.0',
    } satisfies CardInput
    expect(CardInput.parse(input)).toEqual(input)
  })

  it('bounds a delegation input by the start_task limits', () => {
    const base = { toUserId: 'u1', title: '周报', instruction: '做一份', attachmentIds: [] } satisfies DelegationInput
    expect(DelegationInput.safeParse(base).success).toBe(true)
    expect(DelegationInput.safeParse({ ...base, title: 'x'.repeat(41) }).success).toBe(false)
    expect(DelegationInput.safeParse({ ...base, instruction: 'x'.repeat(4001) }).success).toBe(false)
    expect(DelegationInput.safeParse({ ...base, attachmentIds: Array(11).fill('f') }).success).toBe(false)
  })
})

describe('events', () => {
  it('parses every event kind the platform may push', () => {
    const events = [
      { kind: 'delegation.assigned', delegation },
      { kind: 'delegation.changed', delegation: { ...delegation, status: 'running' } },
      {
        kind: 'delegation.reworked',
        delegation: {
          ...delegation,
          status: 'pending',
          reworkCount: 1,
          deliveries: [{ ...delivery, verdict: 'reworked', reworkNote: '第二段少了数据来源' }],
        },
      },
      { kind: 'delegation.relayed', delegation: { ...delegation, relayFrom: { userId: 'u3', userName: '王五' } } },
      {
        kind: 'delegation.questioned',
        confirmation: {
          id: 'c1',
          delegationId: 'd1',
          question: '要连旧版数据一起迁移吗？',
          options: ['连旧数据一起', '只迁新的'],
          status: 'waiting',
          createdAt: '2026-12-03T10:00:00.000Z',
          deadlineAt: '2026-12-03T10:30:00.000Z',
        },
      },
      {
        kind: 'delegation.answered',
        confirmation: {
          id: 'c1',
          delegationId: 'd1',
          question: '要连旧版数据一起迁移吗？',
          options: ['连旧数据一起', '只迁新的'],
          answer: '连旧数据一起',
          status: 'answered',
          createdAt: '2026-12-03T10:00:00.000Z',
          deadlineAt: '2026-12-03T10:30:00.000Z',
        },
      },
      { kind: 'delegation.reminded', id: 'd1', fromUserName: '李四' },
      {
        kind: 'flow.published',
        flow: {
          id: 'sf1',
          authorUserId: 'u1',
          authorName: '张三',
          name: '竞品周报',
          when: '要周报时',
          latestVersion: 1,
          latestPublishedAt: '2026-11-30T08:00:00.000Z',
          installCount: 0,
          status: 'approved',
        },
      },
      {
        kind: 'flow.updated',
        flow: {
          id: 'sf1',
          authorUserId: 'u1',
          authorName: '张三',
          name: '竞品周报',
          when: '要周报时',
          latestVersion: 2,
          latestPublishedAt: '2026-11-30T08:00:00.000Z',
          installCount: 1,
          status: 'approved',
        },
        toVersion: 2,
      },
      { kind: 'presence.changed', platformBotId: 'u1:scout', isOnline: false },
      { kind: 'org.notice', title: '停机维护', text: '周六 20 点升级', at: '2026-11-30T08:00:00.000Z' },
      {
        kind: 'report.weekly',
        report: {
          weekOf: '2026-11-30',
          createdAt: '2026-12-07T01:00:00.000Z',
          created: 12,
          byStatus: { approved: 7, completed: 2, failed: 1, expired: 2 },
          byUser: [{ userId: 'u1', name: '张三', sent: 5, received: 3, done: 3 }],
          medianHours: 6.5,
          reworkRate: 14.3,
          firstPassRate: 71.4,
          confirmationsAsked: 4,
          medianAnswerMinutes: 9,
          relays: 1,
          topUsage: [{ userId: 'u1', name: '张三', tokens: 123456 }],
        },
      },
      {
        kind: 'directory.changed',
        user: { userId: 'u1', name: '张三', isOnline: false, role: 'user', cards: [] },
      },
    ] satisfies PlatformEvent[]
    expect(events.map((event) => PlatformEvent.parse(event))).toEqual(events)
  })

  it('rejects a kind outside the whitelist', () => {
    expect(PlatformEvent.safeParse({ kind: 'files.list' }).success).toBe(false)
  })
})
