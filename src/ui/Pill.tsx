import type { ReactNode } from 'react'

interface Props {
  tone?: 'ok' | 'warn' | 'bad' | 'quiet'
  children: ReactNode
}

/** A short label in a tinted capsule: 接收、在线、状态这类一眼可辨的小标记。 */
export function Pill({ tone, children }: Props) {
  return (
    <span
      data-tone={tone}
      className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs leading-5 font-medium data-[tone=ok]:bg-accent/10 data-[tone=ok]:text-accent data-[tone=warn]:bg-warning/15 data-[tone=warn]:text-warning data-[tone=bad]:bg-danger/10 data-[tone=bad]:text-danger data-[tone=quiet]:bg-surface data-[tone=quiet]:text-muted"
    >
      {children}
    </span>
  )
}
