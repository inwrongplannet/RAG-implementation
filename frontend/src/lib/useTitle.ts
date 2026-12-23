import { useEffect } from 'react'

/** Names the page in the tab, in history and to screen readers. */
export function useTitle(page?: string) {
  useEffect(() => {
    document.title = page ? `${page} · RAG Framework` : 'RAG Framework'
  }, [page])
}
