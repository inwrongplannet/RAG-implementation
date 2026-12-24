import { useEffect } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { markAppUsed } from '../lib/storage'
import Logo from './Logo'

const links = [
  { to: '/chat', label: 'Chat' },
  { to: '/documents', label: 'Documents' },
  { to: '/status', label: 'Status' },
]

export default function AppShell() {
  // From now on `/` opens the chat instead of the landing page.
  useEffect(markAppUsed, [])

  return (
    <div className="flex h-dvh flex-col">
      <header className="shrink-0 border-b border-rule bg-paper">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/about" className="flex items-center gap-2.5 font-semibold" aria-label="About RAG Framework">
            <Logo />
            <span className="hidden sm:inline">RAG Framework</span>
          </Link>
          <nav aria-label="Main" className="flex h-full gap-1">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  `flex items-center border-b-2 px-2.5 pt-0.5 sm:px-3 ${
                    isActive ? 'border-ink font-semibold' : 'border-transparent text-muted hover:text-ink'
                  }`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}
