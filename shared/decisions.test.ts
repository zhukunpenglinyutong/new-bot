import { expect, it } from 'vitest'
import type { Entry } from './bridge'
import { chatOffer, pendingDecisions } from './decisions'
import { SKILL_OFFER_TTL_MS } from './skill'

const NOW = Date.parse('2026-11-27T10:00:00+08:00')
const tool = (seq: number, name: string, output: unknown, at = NOW): Entry => ({
  seq,
  at,
  kind: 'tool',
  name,
  input: {},
  output,
})
const dutyCard = (seq: number, offer: string, botId = 'writer') =>
  tool(seq, 'propose_duty', {
    offer,
    botId,
    baseVersion: 0,
    plan: { purpose: '让公众号每周更新', objectives: [], outOfScope: [] },
    changes: [],
    isReviewOn: true,
  })
const installCard = (seq: number, offer: string, at = NOW) =>
  tool(
    seq,
    'install_skill',
    {
      offer,
      botId: 'writer',
      skills: [
        {
          name: 'xlsx',
          description: '读写 Excel',
          source: { kind: 'github', repo: 'a/b', path: 'xlsx', ref: 'main' },
          fileCount: 3,
          scripts: [],
          isUserInvoked: false,
          bytes: 100,
          replaces: null,
        },
      ],
      skipped: [],
    },
    at,
  )
const question = (seq: number) => tool(seq, 'ask_user', { question: '现在补一次吗？', answers: ['补', '不补'] })
const user = (seq: number): Entry => ({ seq, at: NOW, kind: 'user', text: '好' })
const reply = (seq: number, quoted: number): Entry => ({
  seq,
  at: NOW,
  kind: 'user',
  text: '补',
  quote: { seq: quoted, text: '现在补一次吗？' },
})
const ignored = (seq: number, ask: number): Entry => ({ seq, at: NOW, kind: 'ask-ignored', ask })
const seqs = (entries: Entry[]) => pendingDecisions(entries, NOW).map((decision) => decision.seq)

it('waits on a duty card until it is answered', () => {
  const answer: Entry = { seq: 2, at: NOW, kind: 'duty-answer', offer: 'd1', botId: 'writer', isAccepted: false }
  expect(seqs([dutyCard(1, 'd1')])).toEqual([1])
  expect(seqs([dutyCard(1, 'd1'), answer])).toEqual([])
})

it('drops a duty card once a newer one comes for the same bot, and keeps cards for other bots', () => {
  expect(seqs([dutyCard(1, 'd1'), dutyCard(2, 'd2'), dutyCard(3, 'd3', 'chief')])).toEqual([2, 3])
})

it('drops an install card once it is answered or too old to install', () => {
  const answer: Entry = { seq: 2, at: NOW, kind: 'skill-answer', offer: 'k1', botId: 'writer', names: [] }
  expect(seqs([installCard(1, 'k1')])).toEqual([1])
  expect(seqs([installCard(1, 'k1'), answer])).toEqual([])
  expect(seqs([installCard(1, 'k1', NOW - SKILL_OFFER_TTL_MS)])).toEqual([])
})

it('keeps exactly the unanswered cards for every combination of replies and ignores, in either read order', () => {
  const cards = [
    dutyCard(1, 'old'),
    dutyCard(2, 'd1'),
    dutyCard(3, 'd2', 'chief'),
    installCard(4, 'k1'),
    installCard(5, 'k2'),
  ]
  const actions: Entry[] = [
    ignored(6, 2),
    { seq: 7, at: NOW, kind: 'duty-answer', offer: 'd2', botId: 'chief', isAccepted: false },
    { seq: 8, at: NOW, kind: 'skill-answer', offer: 'k1', botId: 'writer', names: ['xlsx'] },
    ignored(9, 5),
  ]
  for (let mask = 0; mask < 1 << actions.length; mask++) {
    const isApplied = (index: number) => Boolean(mask & (1 << index))
    const entries = [...cards, ...actions.filter((_, index) => isApplied(index))]
    const expected = [2, 3, 4, 5].filter((_, index) => !isApplied(index))
    for (const history of [entries, entries.toReversed()]) {
      expect(seqs(history)).toEqual(expected)
      expect(chatOffer(history, 'old', NOW)?.status).toBe('replaced')
      for (const [index, id] of ['d1', 'd2', 'k1', 'k2'].entries()) {
        expect(chatOffer(history, id, NOW)?.status === 'pending').toBe(!isApplied(index))
      }
    }
  }
})

it('keeps all unanswered questions when the user moves on to a different topic', () => {
  expect(seqs([user(1), question(2)])).toEqual([2])
  expect(seqs([question(1), question(2), user(3)])).toEqual([1, 2])
})

it('keeps only the latest revision of a question even after it is answered or ignored', () => {
  const entries = [
    question(1),
    question(2),
    user(3),
    tool(4, 'ask_user', { question: '改成明天补吗？', answers: ['明天补', '不补'], replaces: [1] }),
    user(5),
    tool(6, 'ask_user', { question: '改成周五补吗？', answers: ['周五补', '不补'], replaces: [4] }),
  ]
  for (const history of [entries, entries.toReversed()]) {
    expect(seqs(history)).toEqual([2, 6])
    expect(seqs([...history, reply(7, 6)])).toEqual([2])
    expect(seqs([...history, ignored(7, 6)])).toEqual([2])
  }
})

it('allows one revision to replace several earlier questions, never a card, itself or a future question', () => {
  const revised = tool(5, 'ask_user', { question: '怎么补？', answers: ['合并', '分开'], replaces: [1, 2, 3, 4, 5, 6] })
  expect(seqs([question(1), dutyCard(2, 'd1'), question(3), installCard(4, 's1'), revised, question(6)])).toEqual([
    2, 4, 5, 6,
  ])
})

it('settles only the question a reply quotes, leaving the others waiting', () => {
  expect(seqs([question(1), question(2), reply(3, 2)])).toEqual([1])
  expect(seqs([question(1), question(2), reply(3, 2), reply(4, 1)])).toEqual([])
})

it('stops waiting on an ask the user ignored, whatever kind it is', () => {
  expect(seqs([question(1), dutyCard(2, 'd1'), installCard(3, 'k1'), ignored(4, 1), ignored(5, 2)])).toEqual([3])
})

it('only lets an automatic closure retire an earlier ordinary question', () => {
  const entries: Entry[] = [
    question(1),
    dutyCard(2, 'd1'),
    installCard(3, 's1'),
    ...[1, 2, 3, 8].map(
      (ask, index): Entry => ({
        kind: 'ask-ignored',
        at: NOW,
        seq: 4 + index,
        isAutomatic: true,
        ask,
      }),
    ),
    question(8),
  ]
  expect(seqs(entries)).toEqual([2, 3, 8])
  expect(seqs(entries.toReversed())).toEqual([2, 3, 8])
})

it('lists the asks oldest first whatever order the entries come in', () => {
  expect(seqs([question(5), dutyCard(2, 'd1'), installCard(3, 'k1')])).toEqual([2, 3, 5])
})

it('keeps unanswered questions even in a very long conversation', () => {
  const messages = Array.from({ length: 150_000 }, (_, index) => user(index + 2))
  expect(seqs([question(1), ...messages, question(150_002)])).toEqual([1, 150_002])
})

it('ignores tool records that are not asks, and asks whose output does not parse', () => {
  expect(seqs([tool(1, 'remember', { saved: 'u1' }), tool(2, 'ask_user', { error: '参数不对' })])).toEqual([])
})
