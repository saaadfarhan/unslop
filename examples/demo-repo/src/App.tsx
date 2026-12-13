import { useState } from 'react'
import { Modal } from './components/Modal'

export function App() {
  const [open, setOpen] = useState(false)

  return (
    <main>
      <h1>unslop demo</h1>
      <button onClick={() => setOpen(true)}>Open settings</button>
      <Modal open={open} onClose={() => setOpen(false)} />
    </main>
  )
}
