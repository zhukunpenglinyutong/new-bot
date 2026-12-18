import { AnimatePresence, motion } from 'motion/react'
import { useEffect, type ReactNode } from 'react'
import { EASE_SHARP } from './drawerMotion'

interface Props {
  open: boolean
  onClose: () => void
  labelledBy: string
  children: ReactNode
}

/** 右侧抽屉：台账的过程、成员的名录、流程的步骤都开在这里，Esc 或点遮罩关。 */
export function Drawer({ open, onClose, labelledBy, children }: Props) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_SHARP }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/25"
          />
          <motion.aside
            aria-labelledby={labelledBy}
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE_SHARP }}
            className="fixed top-3 right-3 bottom-3 z-50 flex w-[min(460px,92vw)] flex-col overflow-hidden rounded-xl bg-surface shadow-pop"
          >
            {children}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}
