import type { ReactNode } from 'react'

interface Props {
  title: string
  sub?: string
  children?: ReactNode
}

/** 对话框右页的页头：标题 + 一句话说明 + 右侧的操作（搜索、按钮）。 */
export function PaneHead({ title, sub, children }: Props) {
  return (
    <div className="flex items-center gap-2.5 px-5 pt-4.5 pb-3">
      <h2 className="shrink-0 text-xl font-semibold tracking-tight whitespace-nowrap">{title}</h2>
      {sub && <span className="min-w-0 truncate text-sm text-soft">{sub}</span>}
      {children && (
        <>
          <span className="flex-1" />
          <span className="flex shrink-0 items-center gap-2.5">{children}</span>
        </>
      )}
    </div>
  )
}
