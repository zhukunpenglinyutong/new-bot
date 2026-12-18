import { bigserial, boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

/** 平台 PostgreSQL 的表。业务查询的 org 作用域收口在 store/。 */

export const org = pgTable('org', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  settings: jsonb('settings').notNull(), // OrgSettings（shared/platform/org.ts）
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const user = pgTable(
  'user',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    name: text('name').notNull(), // display name; duplicates allowed, the id is the identity
    role: text('role').notNull(), // admin | user
    status: text('status').notNull(), // active | disabled
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('user_by_org').on(t.orgId)],
)

export const license = pgTable(
  'license',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    tokenHash: text('token_hash').notNull(), // sha256 hex; the token itself is never stored
    deviceName: text('device_name').notNull().default(''),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('license_by_hash').on(t.tokenHash), index('license_by_user').on(t.userId)],
)

export const application = pgTable(
  'application',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    username: text('username').notNull(),
    bots: jsonb('bots').notNull(), // ExposureItem[]
    deviceCodeHash: text('device_code_hash').notNull(),
    sourceIp: text('source_ip').notNull().default(''),
    status: text('status').notNull(), // pending | approved | rejected
    userId: text('user_id'),
    decidedBy: text('decided_by'), // admin userId
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('application_by_org').on(t.orgId, t.status)],
)

export const botCard = pgTable(
  'bot_card',
  {
    id: text('id').primaryKey(), // `${userId}:${localBotId}`
    orgId: text('org_id').notNull(),
    userId: text('user_id').notNull(),
    localBotId: text('local_bot_id').notNull(),
    name: text('name').notNull(),
    shape: text('shape').notNull(),
    color: text('color').notNull(),
    bio: text('bio').notNull().default(''),
    capabilities: jsonb('capabilities').notNull(), // CardCapabilities
    isDefaultReceiving: boolean('is_default_receiving').notNull().default(false),
    isOnline: boolean('is_online').notNull().default(false),
    isEnabled: boolean('is_enabled').notNull().default(true), // the console's per-card switch
    clientVersion: text('client_version').notNull().default(''),
    status: text('status').notNull(), // active | removed
    mountedAt: timestamp('mounted_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('bot_card_by_org').on(t.orgId), index('bot_card_by_user').on(t.userId)],
)

export const delegation = pgTable(
  'delegation',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    fromUserId: text('from_user_id').notNull(),
    fromUserName: text('from_user_name').notNull(),
    fromBotName: text('from_bot_name'),
    toUserId: text('to_user_id').notNull(),
    toBotId: text('to_bot_id'), // absent: the receiver's default receiving card
    executorBotId: text('executor_bot_id'),
    executorBotName: text('executor_bot_name'),
    title: text('title').notNull(),
    instruction: text('instruction').notNull(),
    deadlineAt: timestamp('deadline_at', { withTimezone: true }),
    status: text('status').notNull(), // DelegationStatus; transitions guarded, finals immutable
    statusText: text('status_text'),
    resultText: text('result_text'),
    rejectReason: text('reject_reason'),
    failureReason: text('failure_reason'),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }), // this dispatch; stalePending compares it
    reworkCount: integer('rework_count').notNull().default(0),
    relayFrom: jsonb('relay_from'), // { userId, userName }: the receiver it was relayed away from
    deadlineRemindedAt: timestamp('deadline_reminded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }), // when it reached a final state
  },
  (t) => [index('delegation_by_from').on(t.orgId, t.fromUserId), index('delegation_by_to').on(t.orgId, t.toUserId)],
)

/** 一轮交付：每交付一次追加一条，验收裁决与退回说明都留在那一轮上。行不可变，裁决只改 verdict。 */
export const delegationDelivery = pgTable(
  'delegation_delivery',
  {
    id: text('id').primaryKey(),
    delegationId: text('delegation_id').notNull(),
    round: integer('round').notNull(), // 1, 2, …: reworkCount + 1 while it was delivered
    resultText: text('result_text').notNull(),
    attachments: jsonb('attachments').notNull(), // DelegationAttachment[]
    verdict: text('verdict').notNull(), // awaiting | approved | reworked | closed
    reworkNote: text('rework_note'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('delegation_delivery_unique').on(t.delegationId, t.round)],
)

/** 执行中的一条确认：执行方的 Bot 问发起方一句，答复回到正在跑的任务里。问答留在台账里，双方可见。 */
export const delegationConfirmation = pgTable(
  'delegation_confirmation',
  {
    id: text('id').primaryKey(),
    delegationId: text('delegation_id').notNull(),
    question: text('question').notNull(),
    options: jsonb('options').notNull(), // string[], 2–4, the suggested one first
    answer: text('answer'),
    status: text('status').notNull(), // waiting | answered | expired
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    deadlineAt: timestamp('deadline_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('delegation_confirmation_by_delegation').on(t.delegationId)],
)

/** 组织周报：每周一份，留 53 周。 */
export const weeklyReport = pgTable('weekly_report', {
  weekOf: text('week_of').primaryKey(), // the Monday that starts the week, Asia/Shanghai, YYYY-MM-DD
  report: jsonb('report').notNull(), // WeeklyReport
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const delegationAttachment = pgTable(
  'delegation_attachment',
  {
    delegationId: text('delegation_id').notNull(),
    fileId: text('file_id').notNull(),
    name: text('name').notNull(),
    size: integer('size').notNull(),
    type: text('type').notNull().default(''),
    direction: text('direction').notNull(), // request | result
  },
  (t) => [index('delegation_attachment_by_delegation').on(t.delegationId)],
)

export const file = pgTable('file', {
  id: text('id').primaryKey(),
  orgId: text('org_id').notNull(),
  uploaderUserId: text('uploader_user_id').notNull(),
  name: text('name').notNull(),
  size: integer('size').notNull(),
  type: text('type').notNull().default(''),
  sha256: text('sha256').notNull(),
  storedPath: text('stored_path').notNull(), // server-generated; the client's name never becomes a path
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const sharedFlow = pgTable(
  'shared_flow',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    authorUserId: text('author_user_id').notNull(),
    name: text('name').notNull(),
    when: text('when').notNull(),
    dependencyNote: text('dependency_note'),
    status: text('status').notNull(), // SharedFlowStatus; review pending keeps the last approved version visible
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('shared_flow_by_org').on(t.orgId, t.status)],
)

export const sharedFlowVersion = pgTable(
  'shared_flow_version',
  {
    id: text('id').primaryKey(),
    flowId: text('flow_id').notNull(),
    version: integer('version').notNull(),
    steps: jsonb('steps').notNull(),
    notes: jsonb('notes').notNull(),
    model: jsonb('model'),
    reviewerUserId: text('reviewer_user_id'),
    reviewerName: text('reviewer_name'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('shared_flow_version_unique').on(t.flowId, t.version)],
)

export const flowInstall = pgTable(
  'flow_install',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    flowId: text('flow_id').notNull(),
    userId: text('user_id').notNull(),
    localBotId: text('local_bot_id').notNull(),
    version: integer('version').notNull(),
    installedAt: timestamp('installed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('flow_install_unique').on(t.flowId, t.userId, t.localBotId),
    index('flow_install_by_flow').on(t.flowId),
    index('flow_install_by_user').on(t.userId),
  ],
)

/** 每用户事件信箱：先落表再推 SSE；离线积压，重连按 cursor 补拉；7 天过期由清理任务删。 */
export const event = pgTable(
  'event',
  {
    cursor: bigserial('cursor', { mode: 'number' }).primaryKey(),
    userId: text('user_id').notNull(),
    kind: text('kind').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('event_by_user').on(t.userId, t.cursor)],
)

export const auditLog = pgTable(
  'audit_log',
  {
    seq: bigserial('seq', { mode: 'number' }).primaryKey(),
    orgId: text('org_id').notNull(),
    actorUserId: text('actor_user_id'),
    actorName: text('actor_name').notNull().default(''),
    action: text('action').notNull(),
    target: text('target').notNull().default(''),
    detail: jsonb('detail'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_by_org').on(t.orgId, t.seq)],
)

export const usageRollup = pgTable(
  'usage_rollup',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    userId: text('user_id').notNull(),
    day: text('day').notNull(),
    botId: text('bot_id'),
    model: text('model').notNull(),
    input: integer('input').notNull().default(0),
    cached: integer('cached').notNull().default(0),
    output: integer('output').notNull().default(0),
    runs: integer('runs').notNull().default(0),
  },
  (t) => [index('usage_by_day').on(t.orgId, t.day)],
)

/** 写操作的幂等键：同样的 key 在 24 小时内返回第一次的响应（at-least-once 客户端靠它安全重试）。 */
export const idempotency = pgTable('idempotency', {
  key: text('key').primaryKey(),
  userId: text('user_id').notNull(),
  status: integer('status').notNull(),
  body: text('body').notNull(),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
})
