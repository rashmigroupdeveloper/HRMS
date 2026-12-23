import ExcelJS from 'exceljs'
import type { BudgetInput } from '../travel-budgets.schema.js'
import { totalsOf, type PolicySnapshot } from '../policy/policy.service.js'

export const budgetApprovalTabs = ['Pending Action', 'Approved', 'Sent Back', 'Expired', 'Rejected'] as const
export type BudgetApprovalTab = (typeof budgetApprovalTabs)[number]
export type ApprovalExportRow = {
  reference: string
  employeeCode: string
  company: string
  requester: string
  designation?: string | null
  department?: string | null
  workflowStatus: string
  decision: string
  comments?: string | null
  approverRole: string
  submittedAt: Date
  budget: BudgetInput
  snapshot: PolicySnapshot | null
  attachment?: string
}

const columns = [
  ['Sl No', 8], ['Tab', 16], ['Budget Ref No', 22], ['Employee ID', 16], ['Company Name', 28],
  ['Requester', 22], ['Designation', 18], ['Department', 18], ['Workflow Status', 22], ['Your Decision', 16],
  ['Your Comments', 24], ['Approver Role', 18], ['Submission Date', 16], ['Travel Type', 14], ['Region / City', 18],
  ['Travel Month', 14], ['Travel From', 20], ['Travel To', 20], ['Purpose of Travel', 28], ['Travel Start', 14],
  ['Travel End', 14], ['No. of Nights', 12], ['Air Ticket by Desk', 14], ['Hotel by Desk', 12], ['Visa by Desk', 12],
  ['Travel Desk Summary', 24], ['Travel Modes', 24], ['Flying Hours', 12], ['Currency', 10], ['Cost per Flying Hour', 16],
  ['Lowest Logical Airfare', 18], ['Hotel Budget per Night', 18], ['Total Hotel Budget', 16], ['Local Conveyance Type', 18],
  ['Total Local Transport', 16], ['Train Budget', 14], ['Bus Budget', 14], ['Self Vehicle Budget', 16],
  ['Local Travel Required', 16], ['Vehicle Type', 16], ['Total Local Travel KM', 16], ['Total Local Travel Budget', 18],
  ['Daily Allowance', 16], ['Own Arrangement Budget', 18], ['Own Arrangement Reason', 24], ['Visa Cost', 12], ['Visa Status', 14],
  ['Miscellaneous Expense', 18], ['Miscellaneous Reason', 24], ['Advance Required', 14], ['Advance Reason', 24],
  ['Limit Exceed Reason', 24], ['Total Estimated Cost', 18], ['Approved Budget', 16], ['Currency', 10], ['Remarks', 28], ['Attachment', 22],
] as const
const amounts = [30, 31, 32, 33, 35, 36, 37, 38, 42, 43, 44, 46, 48, 50, 53, 54]
const blank = '—'
const text = (value: string | null | undefined) => value || blank
const yesNo = (value: boolean) => value ? 'Yes' : 'No'
const date = (value: string | Date) => value ? new Intl.DateTimeFormat('en-IN', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
}).format(new Date(value)) : blank
const rangeDate = (value: string) => new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: '2-digit', timeZone: 'Asia/Kolkata',
}).format(new Date(value))
const slug = (value: string) => value.replace(/ - /g, '_to_').replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_]/g, '')
const segmented = (values: number[], fallback = blank) =>
  values.length > 1 ? values.map((value, i) => `Seg ${i + 1}: ${value}`).join('; ') : values[0] ?? fallback
const flyingRate = (fare: number, hours: number) => hours > 0 && fare > 0 ? Math.round(fare / hours * 100) / 100 : 0

function cellsOf(row: ApprovalExportRow, tab: BudgetApprovalTab, index: number) {
  const { budget: b } = row
  const c = b.costs
  const totals = totalsOf(b, row.snapshot?.level, row.snapshot?.seaReviewer)
  const international = b.travelType === 'International'
  const airModes = c.travelModes.filter(leg => leg.mode === 'Air')
  const sumMode = (mode: 'Air' | 'Train' | 'Bus') => c.travelModes.filter(leg => leg.mode === mode).reduce((sum, leg) => sum + leg.amount, 0)
  const deskAir = international ? c.airBooking === 'TRAVEL_DESK' : airModes.some(leg => leg.deskBooked)
  const deskHotel = c.hotelBooking === 'TRAVEL_DESK'
  const deskVisa = c.visaBooking === 'TRAVEL_DESK'
  const deskTrain = c.travelModes.some(leg => leg.mode === 'Train' && leg.deskBooked)
  const bookingLabel = (label: string, desk: string) => desk === 'SEATD' ? `${label} (SEA Desk)` : desk === 'TRAVEL_DESK' ? `${label} (Yatra)` : ''
  const deskSummary = international ? (b.region === 'South East Asia'
    ? [bookingLabel('Air Ticket', c.airBooking), bookingLabel('Hotels', c.hotelBooking), bookingLabel('Visa', c.visaBooking)]
    : [deskAir ? 'Air Ticket' : '', deskTrain ? 'Train Ticket' : '', deskHotel ? 'Hotels' : '', deskVisa ? 'Visa' : ''])
    : [...c.travelModes.filter(leg => leg.deskBooked).map(leg => `${leg.mode} (Travel Desk)`), deskHotel ? 'Hotels (Travel Desk)' : '']
  const localTypes = c.localConveyanceDetails.map(row => ({ auto: 'Auto', cab: 'Cab', self_vehicle: 'Self Vehicle' })[row.mode])
  const vehicles = c.localConveyanceDetails.map(leg => leg.vehicleType === 'two_wheeler' ? 'Two Wheeler' : leg.vehicleType === 'four_wheeler' ? 'Four Wheeler' : '').filter(Boolean)
  const km = c.localConveyanceDetails.reduce((sum, leg) => sum + leg.distanceKm, 0)
  const self = c.localConveyanceDetails.filter(leg => leg.mode === 'self_vehicle').reduce((sum, leg) => sum + leg.amount, 0)
  const modes = international ? 'Air' : text(c.travelModes.map(leg => {
    const details = [leg.travelClass, leg.deskBooked ? 'Travel Desk' : ''].filter(Boolean).join(', ')
    return details ? `${leg.mode} (${details})` : leg.mode
  }).join(' | '))
  const hours = international ? c.flyingHour || blank : segmented(airModes.map(leg => leg.flyingHour).filter(Boolean), airModes.length ? blank : 'N/A')
  const rate = international ? flyingRate(c.lowestLogicalAirfare, c.flyingHour) || blank
    : segmented(airModes.map(leg => flyingRate(leg.amount, leg.flyingHour)).filter(Boolean), airModes.length ? blank : 'N/A')
  return [
    index + 1, tab, row.reference, row.employeeCode, text(row.company), text(row.requester), text(row.designation), text(row.department),
    row.workflowStatus, row.decision, text(row.comments), row.approverRole, date(row.submittedAt), b.travelType,
    text(international ? b.regionOther || b.region : b.city), b.travelMonth, text(b.fromLocation), text(b.toLocation), text(b.purposeOfTravel),
    date(b.travelStart), date(b.travelEnd), c.noOfNights || blank, yesNo(deskAir), yesNo(deskHotel), yesNo(deskVisa),
    deskSummary.filter(Boolean).join(', ') || 'None', modes, hours, b.currency, rate, international ? c.lowestLogicalAirfare : sumMode('Air'),
    c.hotelBudgetPerNight, totals.hotel, text([...new Set(localTypes)].join(', ')), totals.transport, sumMode('Train'), sumMode('Bus'), self,
    yesNo(c.localTravelRequired), text([...new Set(vehicles)].join(', ') || localTypes[0]), km || blank, totals.transport || blank,
    totals.meals, totals.own, text(c.ownArrangementReason), international ? c.visaCost || blank : 'N/A', international ? text(c.visaStatus) : 'N/A',
    c.miscellaneousExpense, text(c.miscellaneousReason), c.advanceRequired, text(c.advanceReason), text(c.limitExceedReason), totals.total,
    row.workflowStatus === 'Approved' ? totals.total || blank : blank, b.currency, text(c.remarks), text(row.attachment),
  ]
}

export async function budgetApprovalWorkbook(rows: ApprovalExportRow[], tab: BudgetApprovalTab, from?: string, through?: string) {
  const workbook = new ExcelJS.Workbook()
  const ws = workbook.addWorksheet(tab)
  ws.columns = columns.map(([header, width]) => ({ header, width }))
  rows.forEach((row, index) => ws.addRow(cellsOf(row, tab, index)))
  for (const number of amounts) ws.getColumn(number).numFmt = '#,##0.00'
  ws.eachRow((row, number) => {
    const header = number === 1
    row.height = header ? 30 : 22
    row.eachCell(cell => {
      const colour = header ? 'FF0D47A1' : 'FFE0E0E0'
      const edge = { style: 'thin' as const, color: { argb: colour } }
      cell.font = header ? { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } } : { name: 'Arial', size: 10 }
      if (header) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1976D2' } }
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
      cell.border = { left: edge, right: edge, top: edge, bottom: header ? { ...edge, style: 'medium' } : edge }
      if (!header && Number(cell.col) === 10) {
        const ink = { Approved: 'FF2E7D32', Rejected: 'FFC62828', Expired: 'FFC62828', 'Sent Back': 'FFE65100', Pending: 'FFE65100' }[String(cell.value)]
        if (ink) cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: ink } }
      }
    })
  })
  const range = from && through ? `${rangeDate(from)} - ${rangeDate(through)}` : 'All Time'
  const bytes = await workbook.xlsx.writeBuffer()
  return new File([new Uint8Array(bytes)], `Budget_Approvals_${slug(tab)}_${slug(range)}.xlsx`, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
