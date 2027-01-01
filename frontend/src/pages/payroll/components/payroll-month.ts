import { Calculator, FilePlus2, ListChecks, Lock, type LucideIcon, ReceiptText, Stamp } from 'lucide-react'
import type { client } from '@/lib/orpc'
import { toDateInput } from '@/lib/utils'

export type Run = Awaited<ReturnType<typeof client.payroll.list>>['items'][number]
export type MonthCounts = Awaited<ReturnType<typeof client.payroll.list>>['months'][number]
export type Company = Awaited<ReturnType<typeof client.payroll.setup>>['companies'][number]

// The pay month on the Payroll page (2026-12-31): its period, whether its attendance is locked, the companies the role
// covers in full, their regular runs, and each company's people on the rolls (null = the board cannot be read).
// `due`: the pay month to pay now - the attendance month that ended last; only that month is missing a run where a
// company has people and none (today's rolls say nothing about an earlier month).
export type PayMonth = { month: Date; from: Date; to: Date; locked: boolean; due: boolean; companies: Company[]; runs: Run[]; onRolls: Map<number, number> | null }
export type CompanyMonth = { company: { id: number; code: string; name: string }; run?: Run; people: number | null; canCreate: boolean }

// the month's six steps (MONTH_STEPS), each with its mark
export const STEP_ICONS: LucideIcon[] = [Lock, FilePlus2, ListChecks, Calculator, Stamp, ReceiptText]
// runs a page, on the list of every month
export const RUNS_PAGE = 25

// A run's four steps, in their order; an approved run has passed the first three whatever its dates say (inputs are closed
// since 2026-12-09 - runs approved before have no date for it)
export const stepsDone = (run: Pick<Run, 'status' | 'inputsClosedAt' | 'computedAt' | 'payslipsReleasedAt'> | undefined) => {
  const sent = !!run && run.status !== 'DRAFT'
  return [sent || !!run?.inputsClosedAt, sent || !!run?.computedAt, run?.status === 'FINALISED', !!run?.payslipsReleasedAt] as const
}

export type State = 'FINAL' | 'APPROVAL' | 'DRAFT' | 'NONE'
export const stateOf = (run: Run | undefined): State => (!run ? 'NONE' : run.status === 'FINALISED' ? 'FINAL' : run.status === 'IN_APPROVAL' ? 'APPROVAL' : 'DRAFT')

// How far a company's run is, in the order of the month's steps - no run, inputs open, pay to work out, to send, in
// approval, payslips to release, all done: the first row is the company the steps card's button is about
const order = (run: Run | undefined) => {
  if (!run) return 0
  const next = stepsDone(run).indexOf(false)
  return next === -1 ? 6 : next === 2 && run.status === 'IN_APPROVAL' ? 4 : next === 3 ? 5 : next + 1
}

// Each company of the month, the one furthest behind first (then the larger). `empty` (nobody on the rolls and no run) are folded away.
export function rowsOf({ companies, runs, onRolls, due }: PayMonth) {
  const known = new Map(companies.map((c) => [c.id, c]))
  const rows: CompanyMonth[] = runs.map((run) => ({ company: run.company, run, people: due ? (onRolls?.get(run.company.id) ?? null) : null, canCreate: known.get(run.company.id)?.canCreate ?? false }))
  if (due) for (const c of companies) if (!runs.some((r) => r.company.id === c.id)) rows.push({ company: c, people: onRolls ? (onRolls.get(c.id) ?? 0) : null, canCreate: c.canCreate })
  rows.sort((a, b) => order(a.run) - order(b.run) || peopleOf(b) - peopleOf(a) || a.company.code.localeCompare(b.company.code))
  const empty = (r: CompanyMonth) => !r.run && r.people === 0
  return { rows: rows.filter((r) => !empty(r)), empty: rows.filter(empty) }
}
// the people a company's month pays: those its run holds, else those on its rolls
export const peopleOf = (row: CompanyMonth) => row.run?.people ?? row.people ?? 0

export const addMonths = (month: Date, n: number) => new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + n, 1))
export const monthParam = (month: Date) => toDateInput(month).slice(0, 7)
export const parseMonth = (text: string | null) => (text && /^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(text) ? new Date(`${text}-01T00:00:00Z`) : undefined)
// three letters for every month (the browser's own list says "Sept")
export const shortMonth = (month: Date) => month.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long' }).slice(0, 3)
export const count = (n: number) => n.toLocaleString('en-IN')
// a large rupee amount at a glance: 12.46 Cr, 2.94 L, and 84,300 as it is
export const compactRupees = (n: number) => {
  const [value, unit] = Math.abs(n) >= 9_999_500 ? [n / 10_000_000, 'Cr'] : Math.abs(n) >= 100_000 ? [n / 100_000, 'L'] : [n, null]
  return { value: value.toLocaleString('en-IN', { maximumFractionDigits: unit ? 2 : 0 }), unit }
}
export const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`
