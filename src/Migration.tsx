import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { useState } from 'react'
import { strings } from '../shared/strings'
import appIcon from './appIcon.webp'
import { POP } from './ui/motion'
import { useAutoDismiss } from './ui/useAutoDismiss'

export function Migration() {
  const words = strings().main.migration
  return (
    <main className="drag flex h-screen flex-col items-center justify-center gap-3 bg-canvas px-8 text-center text-ink">
      <img src={appIcon} alt="" className="size-14" />
      <h1 className="text-lg font-semibold">{words.title}</h1>
      <p id="migration-status" className="text-sm text-soft">
        {words.progress}
      </p>
      <div
        role="progressbar"
        aria-labelledby="migration-status"
        className="mt-2 h-1 w-60 overflow-hidden rounded-full bg-hover"
      >
        <MotionConfig reducedMotion="user">
          <motion.div
            className="h-full w-1/3 rounded-full bg-ink"
            initial={{ x: '0%' }}
            animate={{ x: '200%' }}
            transition={{ duration: 1.1, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
          />
        </MotionConfig>
      </div>
    </main>
  )
}

const NOTICE_MS = 5000

export function MigrationNotice() {
  const [isShown, setShown] = useState(true)
  useAutoDismiss(isShown ? 0 : undefined, NOTICE_MS, () => setShown(false))
  const words = strings().main.migration
  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {isShown && (
          <motion.div
            {...POP}
            role="status"
            className="pointer-events-none fixed top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-surface p-4 text-ink shadow-pop"
          >
            <img src={appIcon} alt="" className="size-9" />
            <div>
              <p className="text-md font-semibold">{words.title}</p>
              <p className="mt-0.5 text-xs text-soft">{words.done}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
