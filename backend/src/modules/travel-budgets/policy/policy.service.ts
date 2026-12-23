import { ORPCError } from '@orpc/server'
import { today } from '#shared/utils/dates'
import type { BudgetInput } from '../travel-budgets.schema.js'

const classA = new Set(['Mumbai', 'Delhi', 'Kolkata', 'Chennai', 'Bengaluru', 'Hyderabad', 'Pune', 'Ahmedabad', 'Kochin', 'Nagpur', 'Chandigarh', 'Jaipur'])
const classB = new Set(['Lucknow', 'Patna', 'Bhopal', 'Thiruvananthapuram', 'Bhubaneswar', 'Guwahati', 'Ranchi', 'Raipur', 'Dehradun', 'Shimla', 'Srinagar', 'Jammu', 'Gandhinagar', 'Agartala', 'Aizawl', 'Imphal', 'Shillong', 'Kohima', 'Itanagar', 'Gangtok', 'Panaji', 'Vizag', 'Sambalpur', 'Madurai', 'Bilaspur', 'Vijayawada', 'Nasik', 'Coimbatore', 'Hubli', 'Mangalore'])

export const domesticCities = [...classA, ...classB].sort((a, b) => a.localeCompare(b))

const domesticPolicy = {
  'Dom-A': { hotel: [Infinity, Infinity, Infinity], meals: [Infinity, Infinity, Infinity], own: Infinity },
  'Dom-B': { hotel: [5500, 4500, 3500], meals: [800, 700, 600], own: 2000 },
  'Dom-C': { hotel: [4500, 4000, 3000], meals: [700, 600, 500], own: 1500 },
  'Dom-D': { hotel: [3500, 3000, 2500], meals: [600, 500, 400], own: 1000 },
  'Dom-E': { hotel: [3000, 2500, 2000], meals: [500, 400, 300], own: 500 },
  'Dom-F': { hotel: [2500, 2000, 1500], meals: [400, 300, 200], own: 300 },
}

const internationalDailyUsd = {
  'USA / Canada / UK / Europe': 200,
  Africa: 150,
  'South America (Chile / Peru)': 150,
  'Middle East Asia': 150,
  'South East Asia': 100,
  China: 100,
  Others: 100,
}

export type PolicySnapshot = {
  level: string
  toInr: number
  toUsd: number
  rateDate: string | null
  seaReviewer?: boolean
}

const rounded = (amount: number) => Math.round(amount * 100) / 100

export function totalsOf(budget: BudgetInput, level: string | null = null, seaReviewer = false) {
  const c = budget.costs
  const domestic = budget.travelType === 'Domestic'
  const sea = !domestic && budget.region === 'South East Asia'
  const transport = domestic ? c.localConveyanceDetails.reduce((sum, row) => sum + row.amount, 0)
    : sea && c.localTransportDays > 0 ? c.localTransportPerDay * c.localTransportDays : c.localTransport
  const meals = sea && c.dailyAllowanceDays > 0 ? c.dailyAllowancePerDay * c.dailyAllowanceDays : c.dailyAllowance
  const hotel = rounded(c.hotelBudgetPerNight * c.noOfNights)
  const own = domestic ? rounded(c.ownArrangementBudgetPerNight * c.ownArrangementNoOfNights) : 0
  const domesticFares = c.travelModes.reduce((sum, row) => sum + row.amount, 0)
  const fare = domestic ? domesticFares : c.lowestLogicalAirfare
  const visa = domestic ? 0 : c.visaCost
  const other = c.miscellaneousExpense + (sea && seaReviewer ? c.adminExpense + c.bdExpense : 0)
  const total = rounded(fare + transport + meals + hotel + own + visa + other)
  const deskFare = domestic
    ? c.travelModes.reduce((sum, row) => sum + (row.deskBooked && row.mode !== 'Bus' ? row.amount : 0), 0)
    : c.airBooking === 'SELF' ? 0 : fare
  const desk = deskFare + (c.hotelBooking === 'SELF' ? 0 : hotel) + (c.visaBooking === 'SELF' ? 0 : visa)
  const advanceRatio = sea ? level === 'Int-A' || seaReviewer ? 1 : 0.8 : 0.75
  return { fare: rounded(fare), transport: rounded(transport), meals: rounded(meals), hotel, own, visa, other: rounded(other), total, maxAdvance: Math.floor(rounded(total - desk) * advanceRatio) }
}

const closedTravelMonths = new Set(['2026-06'])

export function monthsOf(now: Date) {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  return [...new Set([`${now.getUTCFullYear()}-06`, now.toISOString().slice(0, 7), next.toISOString().slice(0, 7)])]
    .filter(month => !closedTravelMonths.has(month))
}

export function budgetExpired(month: string, status: string | null | undefined, now = today()) {
  if (status === 'APPROVED') return closedTravelMonths.has(month)
  if (status !== 'PENDING') return false
  const [year, n] = month.split('-').map(Number)
  return now >= new Date(Date.UTC(year!, n! + 1, 1))
}

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ORPCError('BAD_REQUEST', { message })
}

export function validateBudget(budget: BudgetInput, policy: PolicySnapshot, now: Date, existingMonth?: string) {
  const { costs: c, travelMonth, travelStart, travelEnd, travelType, region } = budget
  requireThat(!closedTravelMonths.has(travelMonth) || travelMonth === existingMonth, 'This travel month has closed.')
  requireThat(monthsOf(now).includes(travelMonth) || travelMonth === existingMonth, 'Select the current or next travel month.')
  requireThat(travelStart.startsWith(travelMonth + '-') && travelEnd.startsWith(travelMonth + '-') && travelStart <= travelEnd, 'Both dates must fall in the selected month, with the end on or after the start.')
  requireThat(budget.fromLocation && budget.toLocation && budget.purposeOfTravel, 'Enter travel from, travel to and purpose.')
  const nights = (Date.parse(travelEnd) - Date.parse(travelStart)) / 86_400_000
  const days = nights + 1
  requireThat(c.noOfNights <= nights, 'Hotel nights exceed the travel date span.')
  requireThat(c.miscellaneousExpense === 0 || c.miscellaneousReason, 'Enter a reason for miscellaneous expense.')

  requireThat((travelType === 'International' && region === 'South East Asia' && policy.seaReviewer)
    || (c.adminExpense === 0 && c.bdExpense === 0), 'Admin and business-development costs are reserved for the South East Asia reviewer.')
  if (travelType === 'Domestic') {
    requireThat(budget.city, 'Select the destination city.')
    requireThat(c.hotelBooking !== 'SEATD', 'Domestic hotel bookings use the Travel Desk or self-arrangement.')
    requireThat(c.localTravelRequired || c.localConveyanceDetails.length === 0, 'Select local travel before entering local conveyance.')
    requireThat(c.travelModes.every(mode => mode.mode !== 'Bus' || !mode.deskBooked), 'Bus travel is self-arranged.')
    const caps = domesticPolicy[policy.level as keyof typeof domesticPolicy]
    requireThat(caps, 'A verified domestic travel policy level is required.')
    const recognized = domesticCities.find(city => city.toLowerCase() === budget.city.toLowerCase()) ?? budget.city
    const cityClass = classA.has(recognized) ? 0 : classB.has(recognized) ? 1 : 2
    requireThat(c.hotelBudgetPerNight <= caps.hotel[cityClass]!, `Hotel budget per night exceeds INR ${caps.hotel[cityClass]} for this city and policy level.`)
    requireThat(c.dailyAllowance <= caps.meals[cityClass]! * days, `Food and meals exceed INR ${caps.meals[cityClass]! * days} for this trip.`)
    requireThat(c.noOfNights + c.ownArrangementNoOfNights <= nights, 'Hotel and own-arrangement nights exceed the travel date span.')
    requireThat(c.ownArrangementBudgetPerNight <= caps.own, 'Own-arrangement amount exceeds the policy limit.')
    requireThat(!c.ownArrangementBudgetPerNight || c.ownArrangementNoOfNights, 'Enter own-arrangement nights.')
    for (const row of c.localConveyanceDetails) {
      if (row.mode !== 'self_vehicle') continue
      requireThat(row.vehicleType && row.distanceKm, 'Enter the vehicle and distance for self conveyance.')
      const rate = row.vehicleType === 'two_wheeler' ? 4.5 : 10
      requireThat(row.amount <= rounded(rate * row.distanceKm), 'Self-conveyance cost exceeds the policy rate per kilometre.')
    }
  } else {
    requireThat(region && (region !== 'Others' || budget.regionOther), 'Enter the region for international travel.')
    requireThat((c.lowestLogicalAirfare > 0) === (c.flyingHour > 0), 'Enter both lowest logical airfare and flying hours.')
    requireThat((c.hotelBudgetPerNight > 0) === (c.noOfNights > 0), 'Enter both hotel budget per night and number of nights.')
    requireThat(c.visaCost === 0 || c.visaStatus, 'Enter visa status when requesting visa costs.')
    const sea = region === 'South East Asia'
    requireThat(sea || ![c.airBooking, c.hotelBooking, c.visaBooking].includes('SEATD'), 'SEATD booking applies to South East Asia.')
    requireThat((c.localTransportDays <= days && c.dailyAllowanceDays <= days), 'Allowance or transport days exceed the trip duration.')
    const totals = totalsOf(budget, policy.level, policy.seaReviewer)
    if (policy.level !== 'Int-A' && !policy.seaReviewer) {
      const { toUsd } = policy
      const limit = internationalDailyUsd[region]
      const daily = (c.hotelBudgetPerNight + (totals.transport + totals.meals) / days) * toUsd
      const cumulative = (totals.hotel + totals.transport + totals.meals) * toUsd
      const seaExceeded = sea && (c.hotelBudgetPerNight * toUsd > (policy.level === 'Int-B' ? 40 : 30)
        || totals.meals / days * toUsd > (policy.level === 'Int-B' ? 25 : 20)
        || totals.transport / days * toUsd > 100)
      requireThat(!(seaExceeded || daily > limit || cumulative > limit * days) || c.limitExceedReason, 'Enter the justification for exceeding the international policy limit.')
    }
    requireThat(!sea || policy.seaReviewer || c.miscellaneousExpense * policy.toUsd <= 100 * days, 'South East Asia miscellaneous expense exceeds USD 100 per travel day.')
  }
  const totals = totalsOf(budget, policy.level, policy.seaReviewer)
  requireThat(totals.total > 0, 'Enter a budget amount before submitting.')
  requireThat(c.advanceRequired <= totals.maxAdvance, `The advance cannot exceed ${budget.currency} ${totals.maxAdvance} after desk-booked items are excluded.`)
}
