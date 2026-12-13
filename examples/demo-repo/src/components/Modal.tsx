import { useEffect, useRef } from 'react'

interface ModalProps {
  open: boolean
  onClose: () => void
}

export function Modal({ open, onClose }: ModalProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  if (!open) return null

  return (
    <div role="dialog" onKeyDown={(event) => event.key === 'Escape' && onClose()}>
      <input ref={inputRef} placeholder="Name" />
      <button onClick={onClose}>Close</button>
    </div>
  )
}
