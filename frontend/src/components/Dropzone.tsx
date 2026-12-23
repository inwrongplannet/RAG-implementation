import { useRef, useState, type DragEvent } from 'react'
import { UploadSimple } from 'phosphor-react'

export default function Dropzone({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    onFiles(Array.from(e.dataTransfer.files))
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={handleDrop}
      className={`flex flex-wrap items-center gap-x-5 gap-y-3 rounded border border-dashed p-5 ${
        dragging ? 'border-action bg-desk outline-2 outline-action' : 'border-muted bg-paper'
      }`}
    >
      <button type="button" onClick={() => inputRef.current?.click()} className="btn btn-primary">
        <UploadSimple size={18} weight="bold" aria-hidden="true" />
        Choose PDFs
      </button>
      <p className="min-w-0 flex-[1_1_16rem] text-muted">
        Or drop them here. A file with the same name as an indexed one replaces it.
      </p>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        hidden
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []))
          e.target.value = '' // so the same file can be chosen again
        }}
      />
    </div>
  )
}
