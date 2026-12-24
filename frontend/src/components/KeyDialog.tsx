import { useEffect, useRef, useState, type FormEvent } from 'react'

interface Props {
  rejected: boolean
  onSubmit: (key: string, remember: boolean) => void
  onClose: () => void
}

export default function KeyDialog({ rejected, onSubmit, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [key, setKey] = useState('')
  const [remember, setRemember] = useState(false)

  // The native modal traps focus, closes on Escape and restores focus afterwards.
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (key.trim()) onSubmit(key.trim(), remember)
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="key-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      className="m-auto w-[min(27rem,calc(100vw-2rem))] rounded bg-paper p-6 text-ink backdrop:bg-ink/50"
    >
      <h2 id="key-title" className="text-xl">
        {rejected ? "That key wasn't accepted" : 'Enter your API key'}
      </h2>
      <p className="mt-2 text-muted">
        {rejected
          ? 'Check for missing characters, or ask whoever runs this server for a current key.'
          : "Whoever runs this server can give you one. If that's you, it's a key from API_KEYS, not your Gemini key."}
      </p>

      <form onSubmit={handleSubmit} className="mt-5">
        <label htmlFor="api-key" className="font-semibold">
          API key
        </label>
        <input
          id="api-key"
          type="password"
          autoComplete="off"
          autoFocus
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="field mt-1.5 font-mono"
        />

        <label className="mt-4 flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="mt-1 size-4 accent-action"
          />
          <span>
            Remember in this tab
            <span className="block text-sm text-muted">
              Keeps the key through a reload, where scripts on this page can read it. Otherwise it is
              gone when you reload.
            </span>
          </span>
        </label>

        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={onClose} className="btn">
            Cancel
          </button>
          <button type="submit" disabled={!key.trim()} className="btn btn-primary">
            Use key
          </button>
        </div>
      </form>
    </dialog>
  )
}
