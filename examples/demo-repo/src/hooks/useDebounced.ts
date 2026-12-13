import { useEffect, useRef } from 'react'

export function useDebounced<T>(value: T, delay: number, onSettled: (value: T) => void): void {
  const latest = useRef(onSettled)
  latest.current = onSettled

  useEffect(() => {
    const timer = setTimeout(() => latest.current(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
}
