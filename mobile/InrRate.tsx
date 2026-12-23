import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { rpc } from './hrms'

// Live INR equivalent of a contract amount (the user, 2026-12-22). Display only; the salary stays in its currency.
export function useInrRate(currency: string | undefined) {
  const from = (currency || 'INR').toUpperCase()
  const [rate, setRate] = useState<number | null>(from === 'INR' ? 1 : null)
  useEffect(() => {
    if (from === 'INR' || !/^[A-Z]{3}$/.test(from)) {
      setRate(from === 'INR' ? 1 : null)
      return
    }
    let live = true
    void rpc.currency
      .rate({ from, to: 'INR' })
      .then((row) => {
        if (live) setRate(row.rate)
      })
      .catch(() => {
        if (live) setRate(null)
      })
    return () => {
      live = false
    }
  }, [from])
  return rate
}

export function inrText(amount: number, rate: number) {
  return (
    '≈ ₹' +
    (Math.round(amount * rate * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })
  )
}

export function InrLine({
  amount,
  currency,
  color,
}: {
  amount: number
  currency: string
  color: string
}) {
  const rate = useInrRate(currency)
  if ((currency || 'INR').toUpperCase() === 'INR' || rate == null) return null
  return <Text style={{ color, fontSize: 12 }}>{inrText(amount, rate)}</Text>
}
