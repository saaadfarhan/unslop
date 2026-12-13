import { useEffect, useRef } from 'react'

// Deliberately bad code: this is the kind of change an agent reintroduces.
// The guardrail learned from the Modal fix must catch it in a *new* file.
export function Dialog({ open }: { open: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setTimeout(() => {
      inputRef.current?.focus()
    }, 0)
  }, [open])

  return <input ref={inputRef} placeholder="Name" />
}
