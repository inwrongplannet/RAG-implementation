import type { ReactNode } from 'react'

/** A problem and what to do about it. */
export default function Notice({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded border border-error bg-paper px-4 py-3">
      <p className="min-w-0 flex-[1_1_16rem] text-error">{children}</p>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
