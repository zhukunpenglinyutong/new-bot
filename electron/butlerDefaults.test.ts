// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { adoptButlerDefaults, butlerDefaults } from './butlerDefaults'
import type { PlatformSaved } from './platformStore'

const BUTLER = 'platform-butler'
const BIO = '主人的平台管家'
const butlerCard = { localBotId: BUTLER, bio: BIO, isDefaultReceiving: true }
const BEFORE: PlatformSaved = {
  serverUrl: 'http://platform.test',
  exposure: [{ localBotId: 'chief', bio: '用户的主要 Bot', isDefaultReceiving: true }],
  receivingBotId: 'chief',
  publishingBotId: 'chief',
  routingMode: 'butler',
  autoStart: false,
  adminBotId: null,
  butlerBotId: BUTLER,
  butlerDefaultsVersion: 0,
  usageReport: false,
  delivered: [],
  unreported: [],
  cursor: 0,
  admission: { kind: 'none' },
}

const applied = (state: PlatformSaved) => {
  const next = butlerDefaults(state, BIO)
  if (!next) throw new Error('the defaults were not applied')
  return next
}

describe('butlerDefaults', () => {
  it('moves publishing and receiving from the main bot to the butler, adding its card to the list', () => {
    expect(butlerDefaults(BEFORE, BIO)).toMatchObject({
      publishingBotId: BUTLER,
      receivingBotId: BUTLER,
      butlerDefaultsVersion: 1,
      exposure: [{ localBotId: 'chief', bio: '用户的主要 Bot', isDefaultReceiving: false }, butlerCard],
    })
  })

  it('lists the butler as receiving by itself on a fresh install, before anything else is exposed', () => {
    const fresh: PlatformSaved = { ...BEFORE, exposure: [], receivingBotId: null, publishingBotId: null }
    expect(butlerDefaults(fresh, BIO)).toMatchObject({
      publishingBotId: BUTLER,
      receivingBotId: BUTLER,
      exposure: [butlerCard],
    })
  })

  it('takes both roles the first time whatever an older install had, keeping its other cards on the list', () => {
    const older: PlatformSaved = {
      ...BEFORE,
      exposure: [
        { localBotId: 'secretary', bio: '', isDefaultReceiving: true },
        { localBotId: 'chief', bio: '用户的主要 Bot', isDefaultReceiving: false },
      ],
      receivingBotId: 'secretary',
      publishingBotId: 'analyst',
    }
    expect(butlerDefaults(older, BIO)).toMatchObject({
      publishingBotId: BUTLER,
      receivingBotId: BUTLER,
      exposure: [
        { localBotId: 'secretary', bio: '', isDefaultReceiving: false },
        { localBotId: 'chief', bio: '用户的主要 Bot', isDefaultReceiving: false },
        butlerCard,
      ],
    })
  })

  it('marks a butler already on the list as receiving, keeping the bio it has', () => {
    const listed: PlatformSaved = {
      ...BEFORE,
      exposure: [
        { localBotId: 'chief', bio: '', isDefaultReceiving: true },
        { localBotId: BUTLER, bio: '我自己写的简介', isDefaultReceiving: false },
      ],
    }
    expect(butlerDefaults(listed, BIO)).toMatchObject({
      publishingBotId: BUTLER,
      receivingBotId: BUTLER,
      exposure: [
        { localBotId: 'chief', bio: '', isDefaultReceiving: false },
        { localBotId: BUTLER, bio: '我自己写的简介', isDefaultReceiving: true },
      ],
    })
  })

  it('is done once: nothing to change after it ran, even once the user moves the roles off the butler', () => {
    expect(butlerDefaults(applied(BEFORE), BIO)).toBeNull()
    const movedOff: PlatformSaved = {
      ...applied(BEFORE),
      exposure: [{ localBotId: 'chief', bio: '', isDefaultReceiving: true }],
      receivingBotId: 'chief',
      publishingBotId: 'secretary',
    }
    expect(butlerDefaults(movedOff, BIO)).toBeNull()
  })

  it('does nothing without a butler', () => {
    expect(butlerDefaults({ ...BEFORE, butlerBotId: null }, BIO)).toBeNull()
  })
})

describe('adoptButlerDefaults', () => {
  it('writes the new defaults once, and never again once they are in place', () => {
    let state: PlatformSaved | null = BEFORE
    const write = vi.fn((next: PlatformSaved) => {
      state = next
    })
    adoptButlerDefaults({ view: () => state, write })
    expect(state).toMatchObject({ publishingBotId: BUTLER, receivingBotId: BUTLER, butlerDefaultsVersion: 1 })
    adoptButlerDefaults({ view: () => state, write })
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('leaves an installation that is not there alone', () => {
    const write = vi.fn()
    adoptButlerDefaults({ view: () => null, write })
    expect(write).not.toHaveBeenCalled()
  })
})
