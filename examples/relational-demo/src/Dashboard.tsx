import { useEffect, useState } from 'react'

export function Dashboard(props: { count: number }) {
  const [data, setData] = useState<number | null>(null)

  useEffect(() => {
    fetch('/api/data')
      .then((r) => r.json())
      .then((d) => setData(d))
  }, [])

  return (
    <div>
      {props.count} / {data}
    </div>
  )
}
