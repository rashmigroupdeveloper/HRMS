import type { client } from '@/lib/orpc'

export type ApprovalBudgetRow = Awaited<ReturnType<typeof client.travelBudgets.forApproval>>
export type BudgetRow = Omit<ApprovalBudgetRow, 'reviewDraft' | 'reviewOptions'> & { canAmendApproved?: boolean }
export type BudgetOptions = Awaited<ReturnType<typeof client.travelBudgets.options>>
export type Budget = BudgetRow['budget']
export type Costs = Budget['costs']

export const STATUS = {
  DRAFT: ['Draft', 'neutral'],
  PENDING: ['In approval', 'warning'],
  SENT_BACK: ['Returned', 'warning'],
  APPROVED: ['Approved', 'positive'],
  REJECTED: ['Rejected', 'negative'],
  CANCELLED: ['Withdrawn', 'neutral'],
  WITHDRAWN: ['Withdrawn', 'neutral'],
  EXPIRED: ['Expired', 'neutral'],
} as const

export const createBudget = (travelMonth: string): Budget => ({
  travelType: 'Domestic', travelMonth, travelStart: '', travelEnd: '', fromLocation: '', toLocation: '',
  city: '', region: '', regionOther: '', purposeOfTravel: '', currency: 'INR',
  costs: {
    travelModes: [], localConveyanceDetails: [], localTravelRequired: false, airBooking: 'SELF',
    hotelBooking: 'SELF', visaBooking: 'SELF', lowestLogicalAirfare: 0, flyingHour: 0, hotelBudgetPerNight: 0,
    noOfNights: 0, ownArrangementBudgetPerNight: 0, ownArrangementNoOfNights: 0, localTransport: 0,
    localTransportPerDay: 0, localTransportDays: 0, dailyAllowance: 0, dailyAllowancePerDay: 0, dailyAllowanceDays: 0,
    visaStatus: '', visaCost: 0, miscellaneousExpense: 0, miscellaneousReason: '', advanceRequired: 0, adminExpense: 0,
    bdExpense: 0, remarks: '', limitExceedReason: '',
  },
})
