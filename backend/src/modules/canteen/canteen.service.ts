import { createHash } from 'node:crypto'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import { ALL_OF_GROUP, assertWholeSlice, hasLevelAt, levelOver, scopeOf, SYSTEM_SCOPE } from '#core/auth/scope'
import { encrypt } from '#core/crypto/encryption'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import { readFirstSheet, type CellValue } from '#core/excel/workbook'
import { reportFile, reportSheet } from '#core/excel/report'
import { deleteFile, readStoredFile, saveFile } from '#core/storage/file-storage'
import type { CurrentUser } from '#core/rpc/procedures'
import { accountsService } from '#modules/accounts'
import { employeesService, jobHistoryService } from '#modules/employees'
import { companiesService, departmentsService, salaryComponentsService } from '#modules/organization'
import { hasPaiseOnly, toPaise, fromPaise } from '#shared/utils/money'
import { localDay, wallClockToInstant } from '#shared/utils/time'
import * as repo from './canteen.repository.js'
import type { correctionInput, importInput, policyInput, rangeInput, releaseInput } from './canteen.schema.js'
const ZONE = 'Asia/Kolkata'; // This INR Canteen Report is from the Indian RML canteens; shown explicitly on review/export.
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const hash = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex')
const dayOf = (t: Date) => localDay(t, ZONE)
const slice = (companyId: number | null, departmentId: number | null = null) => ({
    companyId, plantId: null, departmentId
})
const whole = (v: CurrentUser, level: 'READ' | 'WRITE') => {
    const l = levelOver(v, 'CANTEEN', ALL_OF_GROUP)
    return l === 'WRITE' || (level === 'READ' && l === 'READ')
}
const num = (v: {
    toNumber(): number
} | null) => v?.toNumber() ?? null
function fail(message: string): never {
    throw new ORPCError('CONFLICT', {
        message
    })
}
function notOwn(viewer: CurrentUser, id: number) {
    if (viewer.employeeId === id)
        throw new ORPCError('FORBIDDEN', {
            message: 'Ask another authorised operator to review your own canteen charge'
        })
}
export function policyFor(policies: repo.Policy[], b: {
    companyId: number
    departmentId: number
    consumedAt: Date
}) {
    const eligible = policies.filter(p => p.effectiveFrom <= dayOf(b.consumedAt) && (p.companyId === null || p.companyId === b.companyId) && (p.departmentId === null || p.departmentId === b.departmentId))
    return eligible.sort((a, b) => (Number(b.companyId !== null) + Number(b.departmentId !== null)) - (Number(a.companyId !== null) + Number(a.departmentId !== null)) || b.effectiveFrom.getTime() - a.effectiveFrom.getTime() || b.version - a.version)[0] ?? null
}
export function priceOf(b: {
    quantity: number
    actualTotal: number | null
    actualUnitPriceOverride: number | null
}, p: {
    isEnabled: boolean
    mode: string
    discountPercent: number | null
} | null) {
    const basis = b.actualUnitPriceOverride === null ? b.actualTotal : fromPaise(toPaise(b.actualUnitPriceOverride) * b.quantity)
    if (!p)
        return {
            basis, amount: null, discount: null, issue: 'No dated canteen policy'
        }
    if (!p.isEnabled)
        return {
            basis, amount: null, discount: null, issue: 'Policy paused; no automatic deduction'
        }
    if (p.mode === 'FREE')
        return {
            basis, amount: 0, discount: basis, issue: null
        }
    if (basis === null)
        return {
            basis, amount: null, discount: null, issue: 'Actual price missing; enter a verified price'
        }
    const bp = p.mode === 'DISCOUNT_PERCENT' ? Math.round((p.discountPercent ?? 0) * 100) : 0
    const amount = fromPaise(Math.round(toPaise(basis) * (10000 - bp) / 10000))
    return {
        basis, amount, discount: fromPaise(toPaise(basis) - toPaise(amount)), issue: null
    }
}
function componentValid(p: repo.Policy) {
    const c = p.deductionComponent
    return p.mode === 'FREE' || !!(c && c.isActive && c.kind === 'DEDUCTION' && c.enteredMonthly && !c.statutoryRole && !c.loanRole && !c.settlementRole)
}
function valuation(b: repo.Booking, policies: repo.Policy[]) {
    const charge = b.charges[0]
    const policy = charge?.policy ?? policyFor(policies, b)
    const price = charge ? {
        basis: num(charge.basisAmount), amount: num(charge.amount), discount: charge.basisAmount === null ? null : fromPaise(toPaise(charge.basisAmount.toNumber()) - toPaise(charge.amount.toNumber())), issue: null
    } : priceOf({
        quantity: b.quantity, actualTotal: num(b.actualTotal), actualUnitPriceOverride: num(b.actualUnitPriceOverride)
    }, policy ? {
        ...policy, discountPercent: num(policy.discountPercent)
    } : null)
    if (!charge && policy && !componentValid(policy))
        price.issue = 'Choose an active canteen deduction component'
    if (!charge && b.employee.companyId !== b.companyId)
        price.issue = 'Employee moved company; resolve the source-company charge before release'
    return {
        policy, price, charge
    }
}
function publicBooking(b: repo.Booking, policies: repo.Policy[], viewer: CurrentUser) {
    const { policy, price, charge } = valuation(b, policies)
    const status = charge ? (charge.amount.toNumber() === 0 ? 'FREE' : charge.payrollMember?.run.status === 'FINALISED' ? 'COLLECTED' : charge.payrollRunEmployeeId ? 'IN_PAYROLL' : 'RELEASED') : price.issue ? 'REVIEW' : 'READY'
    return {
        id: b.id, employeeId: b.employeeId, employeeCode: b.employee.employeeCode, employee: employeesService.fullName(b.employee), companyId: b.companyId, company: `${b.company.code} · ${b.company.name}`, departmentId: b.departmentId, department: b.department.name, consumedAt: b.consumedAt, date: dayOf(b.consumedAt), foodType: b.foodType, quantity: b.quantity, actualTotal: num(b.actualTotal), itemTotal: num(b.itemTotal), override: num(b.actualUnitPriceOverride), correctionReason: b.correctionReason, updatedAt: b.updatedAt, device: b.deviceName, location: b.transactionLocation, status, basis: price.basis, amount: price.amount, discount: price.discount, issue: price.issue, policy: policy ? {
            id: policy.id, version: policy.version, mode: policy.mode, percent: num(policy.discountPercent), effectiveFrom: policy.effectiveFrom
        } : null, charge: charge ? {
            id: charge.id, revision: charge.revision, releasedAt: charge.releasedAt, payMonth: charge.payrollMember?.run.payMonth ?? null
        } : null, canRelease: !charge && !price.issue && viewer.employeeId !== b.employeeId && hasLevelAt(viewer, 'CANTEEN', b, 'WRITE'), canCorrect: !charge && viewer.employeeId !== b.employeeId && hasLevelAt(viewer, 'CANTEEN', b, 'WRITE'), canVoid: !!charge && viewer.employeeId !== b.employeeId && hasLevelAt(viewer, 'CANTEEN', b, 'WRITE') && (!charge.payrollMember || charge.payrollMember.run.status === 'DRAFT' && levelOver(viewer, 'PAYROLL', slice(b.companyId)) === 'WRITE')
    }
}
export async function setup(viewer: CurrentUser) {
    const [companies, departments, components, policies] = await Promise.all([companiesService.listCompanies(), departmentsService.listDepartments(), salaryComponentsService.listSalaryComponents(), repo.allPolicies()])
    const canConfigure = viewer.isSuperAdmin || await accountsService.canUseMasterControl(viewer)
    const visible = companies.filter(c => scopeOf(viewer, 'CANTEEN').slices === 'ALL' || scopeOf(viewer, 'CANTEEN').slices !== 'ALL' && (scopeOf(viewer, 'CANTEEN').slices as readonly {
        companyId: number | null
    }[]).some(s => s.companyId === null || s.companyId === c.id))
    const ids = new Set(visible.map(c => c.id))
    return {
        canDownloadOriginal: whole(viewer, 'READ'), companies: visible.map(c => ({
            id: c.id, code: c.code, name: c.name, canConfigure: canConfigure && levelOver(viewer, 'CANTEEN', slice(c.id)) === 'WRITE'
        })), departments, components: components.filter(c => c.kind === 'DEDUCTION' && c.enteredMonthly && !c.statutoryRole && !c.loanRole && !c.settlementRole), canConfigureGroup: canConfigure && whole(viewer, 'WRITE'), policies: policies.filter(p => p.companyId === null || ids.has(p.companyId)).map(p => ({
            ...p, discountPercent: num(p.discountPercent)
        })), timezone: ZONE
    }
}
export async function savePolicy(input: z.infer<typeof policyInput>, viewer: CurrentUser) {
    if (!viewer.isSuperAdmin)
        await accountsService.assertMasterControl(viewer)
    assertWholeSlice(viewer, 'CANTEEN', slice(input.companyId), 'Canteen policy')
    if (input.companyId !== null) {
        const c = (await companiesService.listCompanies()).find(c => c.id === input.companyId)
        if (!c || !c.isActive)
            throw new ORPCError('BAD_REQUEST', {
                message: 'Choose an active company'
            })
    }
    if (input.departmentId !== null && !((await departmentsService.listDepartments()).some(d => d.id === input.departmentId && d.isActive)))
        throw new ORPCError('BAD_REQUEST', {
            message: 'Choose an active department'
        })
    return prisma.$transaction(async (tx) => {
        await repo.lock(tx)
        const existing = (await repo.allPolicies(tx)).filter(p => p.companyId === input.companyId && p.departmentId === input.departmentId)
        const version = existing.reduce((n, p) => Math.max(n, p.version), 0)
        if (version !== input.expectedVersion)
            fail('Policy changed. Reload before saving.')
        if (input.mode !== 'FREE') {
            const c = (await salaryComponentsService.listSalaryComponents()).find(c => c.id === input.deductionComponentId)
            if (!c || !c.isActive || c.kind !== 'DEDUCTION' || !c.enteredMonthly || c.statutoryRole || c.loanRole || c.settlementRole)
                throw new ORPCError('BAD_REQUEST', {
                    message: 'Choose an active monthly deduction component without statutory/loan/settlement use'
                })
        }
        const { expectedVersion: _version, ...data } = input
        return repo.createPolicy({
            ...data, deductionComponentId: input.mode === 'FREE' ? null : input.deductionComponentId, version: version + 1
        }, viewer.employeeId, tx)
    })
}
export async function list(input: z.infer<typeof rangeInput>, viewer: CurrentUser) {
    const [rows, policies] = await Promise.all([repo.list(scopeOf(viewer, 'CANTEEN'), input), repo.allPolicies()])
    if (rows.length > 50000)
        throw new ORPCError('BAD_REQUEST', {
            message: 'Narrow the period to 50,000 bookings or fewer'
        })
    const all = rows.map(b => publicBooking(b, policies, viewer))
    const filtered = all.filter(b => input.status === 'ALL' || b.status === input.status)
    const sum = (key: 'basis' | 'amount' | 'discount') => fromPaise(all.reduce((n, b) => n + toPaise(b[key] ?? 0), 0))
    const departments = [...new Set(all.map(b => b.departmentId))].map(id => {
        const own = all.filter(b => b.departmentId === id)
        return {
            id, name: own[0]!.department, quantity: own.reduce((n, b) => n + b.quantity, 0), amount: fromPaise(own.reduce((n, b) => n + toPaise(b.amount ?? 0), 0))
        }
    })
    return {
        items: filtered.slice((input.page - 1) * 50, input.page * 50), total: filtered.length, readyCount: filtered.filter(b => b.canRelease).length, readyIds: filtered.filter(b => b.canRelease).slice(0, 2000).map(b => b.id), summary: {
            bookings: all.length, quantity: all.reduce((n, b) => n + b.quantity, 0), basis: sum('basis'), discount: sum('discount'), amount: sum('amount'), unknownCosts: all.filter(b => b.basis === null).length, review: all.filter(b => b.status === 'REVIEW').length, ready: all.filter(b => b.canRelease).length
        }, departments
    }
}
export async function exportRegister(input: z.infer<typeof rangeInput>, viewer: CurrentUser) {
    const [rows, policies] = await Promise.all([repo.list(scopeOf(viewer, 'CANTEEN'), input), repo.allPolicies()])
    if (rows.length > 50000)
        throw new ORPCError('BAD_REQUEST', {
            message: 'Narrow the period'
        })
    return reportFile([reportSheet('Canteen charges', rows.map(b => publicBooking(b, policies, viewer)).filter(b => input.status === 'ALL' || b.status === input.status), [{
                header: 'Employee code', value: r => r.employeeCode, text: true
            }, {
                header: 'Employee', value: r => r.employee, width: 28
            }, {
                header: 'Legal company', value: r => r.company, width: 28
            }, {
                header: 'Department', value: r => r.department
            }, {
                header: 'Meal date (IST)', value: r => r.date, date: true
            }, {
                header: 'Food', value: r => r.foodType
            }, {
                header: 'Quantity', value: r => r.quantity
            }, {
                header: 'Full actual cost', value: r => r.basis
            }, {
                header: 'Policy discount', value: r => r.discount
            }, {
                header: 'Employee charge', value: r => r.amount
            }, {
                header: 'Recorded item total (reference)', value: r => r.itemTotal
            }, {
                header: 'Status', value: r => r.status
            }, {
                header: 'Review issue', value: r => r.issue, width: 44
            }, {
                header: 'Policy version', value: r => r.policy?.version
            }])], {
        title: 'Canteen deductions', preparedBy: viewer.name, coverage: 'Matching legal-placement Canteen scope, date/company/department/search/status filters. INR values; a missing cost is blank, never zero.'
    }, 'canteen-charges')
}
// Exact supplied Canteen Report layout. No formulas, names, department strings or serials are treated as authority.
const HEADERS = ['Sl.no', 'Employee Code', 'Employee Name', 'Department', 'Department ID', 'Company Name', 'Date', 'Time of Booking', 'Type of Food', 'Balance', 'Actual Price', 'Item Qty.', 'Item Price(Rs.)', 'Total Actual Price', 'Total Item Price', 'Device Name', 'Device ID', 'Transaction Location']
const text = (v: CellValue | undefined) => String(v ?? '').trim()
function cash(v: CellValue | undefined) {
    if (v === null || v === undefined || v === '')
        return null
    const n = Number(v)
    if (!Number.isFinite(n) || n < 0 || n > 10000000 || !hasPaiseOnly(n))
        throw new Error('Prices must be non-negative INR amounts with at most two decimals')
    return n
}
function dateTime(d: CellValue | undefined, t: CellValue | undefined) {
    let date: Date
    if (d instanceof Date)
        date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
    else {
        const m = text(d).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
        if (!m)
            throw new Error('Date must use day/month/year')
        date = new Date(Date.UTC(+m[3]!, +m[2]! - 1, +m[1]!))
        if (date.getUTCDate() !== +m[1]! || date.getUTCMonth() !== +m[2]! - 1)
            throw new Error('Date does not exist')
    }
    let h: number, m: number, s: number
    if (t instanceof Date) {
        h = t.getUTCHours()
        m = t.getUTCMinutes()
        s = t.getUTCSeconds()
    }
    else if (typeof t === 'number' && t >= 0 && t < 1) {
        const sec = Math.round(t * 86400)
        h = Math.floor(sec / 3600)
        m = Math.floor(sec % 3600 / 60)
        s = sec % 60
    }
    else {
        const v = text(t).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
        if (!v)
            throw new Error('Booking time must use HH:MM:SS')
        h = +v[1]!
        m = +v[2]!
        s = +(v[3] ?? 0)
    }
    if (h > 23 || m > 59 || s > 59)
        throw new Error('Booking time is invalid')
    date.setUTCHours(h, m, s)
    const instant = wallClockToInstant(date, ZONE)
    if (instant.getTime() > Date.now() + 600000)
        throw new Error('Booking time is in the future')
    return instant
}
async function prepare(input: z.infer<typeof importInput>, viewer: CurrentUser, db?: DbClient) {
    if (input.file.size > 10 * 1024 * 1024 || !input.file.name.toLowerCase().endsWith('.xlsx'))
        throw new ORPCError('BAD_REQUEST', {
            message: 'Choose the original XLSX file up to 10 MB'
        })
    const bytes = new Uint8Array(await input.file.arrayBuffer())
    let sheet
    try {
        sheet = await readFirstSheet(bytes)
    }
    catch {
        throw new ORPCError('BAD_REQUEST', {
            message: 'The canteen workbook cannot be read'
        })
    }
    if (sheet.headers.length !== HEADERS.length || !HEADERS.every(h => sheet.headers.includes(h)) || new Set(sheet.headers).size !== sheet.headers.length)
        throw new ORPCError('BAD_REQUEST', {
            message: 'Use the original Canteen Report columns without renaming them'
        })
    if (!sheet.rows.length || sheet.rows.length > 50000)
        throw new ORPCError('BAD_REQUEST', {
            message: 'Use 1–50,000 booking rows per file'
        })
    const fileHash = hash(bytes)
    const codes = [...new Set(sheet.rows.map(r => text(r.values['Employee Code']).toUpperCase()))]
    const ids = await employeesService.mapCodesToIds(codes, db)
    const people = await employeesService.listAttendancePeople({
        scope: SYSTEM_SCOPE, ids: [...new Set(ids.values())], from: new Date('2000-01-01'), to: new Date('2200-01-01')
    }, db)
    const personOf = new Map(people.map(p => [p.id, p]))
    const placements = await jobHistoryService.canteenPlacements([...new Set(ids.values())], new Date('2200-01-01'), db)
    const placementsByEmployee = new Map<number, typeof placements>()
    for (const p of placements) {
        const list = placementsByEmployee.get(p.employeeId) ?? []
        list.push(p)
        placementsByEmployee.set(p.employeeId, list)
    }
    
    const keep = new Map(input.keepDuplicates.map(r => [r.rowNumber, r.reason]))
    const reviews: {
        rowNumber: number
        code: string | null
        status: string
        note: string
    }[] = []
    const rows: {
        sourceRowNumber: number
        sourceKey: string
        fingerprint: string
        employeeId: number
        companyId: number
        plantId: number
        departmentId: number
        consumedAt: Date
        foodType: string
        quantity: number
        actualUnitPrice: number | null
        actualTotal: number | null
        itemUnitPrice: number | null
        itemTotal: number | null
        deviceName: string | null
        deviceCode: string | null
        transactionLocation: string | null
        sourceSnapshotEncrypted: string
        duplicateReason: string | null
    }[] = []
    for (const r of sheet.rows) {
        const code = text(r.values['Employee Code']).toUpperCase()
        const employeeId = ids.get(code)
        const person = employeeId ? personOf.get(employeeId) : null
        try {
            const consumedAt = dateTime(r.values.Date, r.values['Time of Booking'])
            const day = dayOf(consumedAt)
            const placement = employeeId ? placementsByEmployee.get(employeeId)?.find(p => p.effectiveFrom <= day) : null
            if (!person || !placement || !hasLevelAt(viewer, 'CANTEEN', placement, 'WRITE')) {
                reviews.push({
                    rowNumber: r.rowNumber, code: null, status: 'BLOCKED', note: 'Employee or dated legal placement cannot be imported within your access'
                })
                continue
            }
            if (person.dateOfJoining > day || person.dateOfLeaving && person.dateOfLeaving < day)
                throw new Error('Meal is outside recorded employment dates')
            const quantity = Number(r.values['Item Qty.'])
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000)
                throw new Error('Item quantity must be a positive whole number up to 1,000')
            const actualUnitPrice = cash(r.values['Actual Price']), actualTotal = cash(r.values['Total Actual Price']), itemUnitPrice = cash(r.values['Item Price(Rs.)']), itemTotal = cash(r.values['Total Item Price'])
            if (actualUnitPrice !== null && actualTotal !== null && toPaise(actualUnitPrice) * quantity !== toPaise(actualTotal) || itemUnitPrice !== null && itemTotal !== null && toPaise(itemUnitPrice) * quantity !== toPaise(itemTotal))
                throw new Error('Unit price × quantity does not match the reported total')
            const foodType = text(r.values['Type of Food']).replace(/\s+/g, ' ').toUpperCase()
            if (!foodType || foodType.length > 100)
                throw new Error('Food type is missing or too long')
            const deviceCode = text(r.values['Device ID']) || null, deviceName = text(r.values['Device Name']) || null
            const fingerprint = hash(JSON.stringify([employeeId, consumedAt.toISOString(), foodType, deviceCode ?? deviceName]))
            rows.push({
                sourceRowNumber: r.rowNumber, sourceKey: hash(`${fileHash}:${r.rowNumber}`), fingerprint, employeeId: employeeId!, companyId: placement.companyId, plantId: placement.plantId, departmentId: placement.departmentId, consumedAt, foodType, quantity, actualUnitPrice, actualTotal, itemUnitPrice, itemTotal, deviceName, deviceCode, transactionLocation: text(r.values['Transaction Location']) || null, sourceSnapshotEncrypted: encrypt(JSON.stringify(r.values)), duplicateReason: keep.get(r.rowNumber) ?? null
            })
            reviews.push({
                rowNumber: r.rowNumber, code: person.employeeCode, status: 'READY', note: actualTotal === null ? 'Actual cost missing; retained for review, not automatically charged' : 'Ready to import'
            })
        }
        catch (e) {
            reviews.push({
                rowNumber: r.rowNumber, code: person && hasLevelAt(viewer, 'CANTEEN', person, 'WRITE') ? code : null, status: 'INVALID', note: e instanceof Error ? e.message : 'Invalid booking'
            })
        }
    }
    const existing = await repo.fingerprints([...new Set(rows.map(r => r.fingerprint))], db)
    const sourceKeys = new Set(existing.map(r => r.sourceKey)), seen = new Set(existing.map(r => r.fingerprint))
    const reviewOf = new Map(reviews.map(r => [r.rowNumber, r]))
    const eligible = rows.filter(r => {
        const v = reviewOf.get(r.sourceRowNumber)!
        if (sourceKeys.has(r.sourceKey)) {
            v.status = 'DUPLICATE'
            v.note = 'This exact file row is already retained'
            return false
        }
        if (seen.has(r.fingerprint) && !r.duplicateReason) {
            v.status = 'REVIEW_DUPLICATE'
            v.note = 'Matching booking evidence exists. Exclude this row or explicitly keep a separate booking with a reason.'
            return false
        }
        seen.add(r.fingerprint)
        return true
    })
    const dates = rows.map(r => dayOf(r.consumedAt).getTime())
    const from = dates.length ? new Date(Math.min(...dates)) : null, to = dates.length ? new Date(Math.max(...dates)) : null
    if (from && to && to.getTime() - from.getTime() > 62 * 86400000)
        throw new ORPCError('BAD_REQUEST', {
            message: 'Use at most 62 days per file'
        })
    const token = hash(JSON.stringify([fileHash, viewer.accountId, viewer.activeRoleId, reviews, eligible.map(r => [r.sourceKey, r.companyId, r.plantId, r.departmentId, r.duplicateReason])]))
    return {
        bytes, fileHash, rows: eligible, reviews, from, to, token, rowCount: sheet.rows.length
    }
}
export async function previewImport(input: z.infer<typeof importInput>, viewer: CurrentUser) {
    const p = await prepare(input, viewer)
    return {
        rowCount: p.rowCount, ready: p.rows.length, duplicates: p.reviews.filter(r => r.status === 'DUPLICATE').length, blocked: p.reviews.filter(r => !['READY', 'DUPLICATE'].includes(r.status)).length, missingPrices: p.rows.filter(r => r.actualTotal === null).length, from: p.from, to: p.to, reviewToken: p.token, issues: p.reviews.filter(r => r.status !== 'READY' || r.note !== 'Ready to import').slice(0, 100), issueCount: p.reviews.filter(r => r.status !== 'READY' || r.note !== 'Ready to import').length
    }
}
export async function importFile(input: z.infer<typeof importInput>, viewer: CurrentUser) {
    if (!input.reviewToken)
        throw new ORPCError('BAD_REQUEST', {
            message: 'Preview the canteen file first'
        })
    const initial = await prepare(input, viewer)
    if (!initial.rows.length || !initial.from || !initial.to)
        throw new ORPCError('BAD_REQUEST', {
            message: 'No new eligible bookings'
        })
    const storageKey = await saveFile({
        area: 'canteen-imports', owner: [`${initial.from.toISOString().slice(0, 10)}_to_${initial.to.toISOString().slice(0, 10)}`, input.file.name], what: 'ORIGINAL'
    }, MIME, initial.bytes)
    try {
        return await prisma.$transaction(async (tx) => {
            await repo.lock(tx)
            const p = await prepare(input, viewer, tx)
            if (p.token !== input.reviewToken)
                fail('The import changed since preview. Review it again.')
            const batch = await repo.createImport({
                fileName: input.file.name, fileHash: p.fileHash, fileStorageKey: storageKey, rowCount: p.rowCount, addedCount: p.rows.length, duplicateCount: p.reviews.filter(r => r.status === 'DUPLICATE').length, skippedCount: p.reviews.filter(r => !['READY', 'DUPLICATE'].includes(r.status)).length, fromDate: p.from!, toDate: p.to!
            }, viewer.employeeId, tx)
            await repo.createBookings(p.rows.map(r => ({
                ...r, importId: batch.id
            })), viewer.employeeId, tx)
            return {
                id: batch.id, added: p.rows.length
            }
        }, {
            timeout: 120000
        })
    }
    catch (e) {
        await deleteFile(storageKey)
        throw e
    }
}
export async function exportImportReview(input: z.infer<typeof importInput>, viewer: CurrentUser) {
    const p = await prepare(input, viewer)
    return reportFile([reportSheet('Canteen import review', p.reviews, [{
                header: 'Source row', value: r => r.rowNumber
            }, {
                header: 'Employee code', value: r => r.code, text: true
            }, {
                header: 'Result', value: r => r.status
            }, {
                header: 'Review note', value: r => r.note, width: 80
            }])], {
        title: 'Canteen import review', preparedBy: viewer.name, coverage: 'All source rows with outside-scope identities masked. Preview only; no deduction posted.'
    }, 'canteen-import-review')
}
export async function correctPrice(input: z.infer<typeof correctionInput>, viewer: CurrentUser) {
    return prisma.$transaction(async (tx) => {
        await repo.lock(tx)
        const b = await repo.find(input.id, scopeOf(viewer, 'CANTEEN', 'WRITE'), tx)
        if (!b)
            throw new ORPCError('NOT_FOUND', {
                message: 'No accessible booking found'
            })
        notOwn(viewer, b.employeeId)
        if (toPaise(input.actualUnitPrice) * b.quantity > 1_000_000_000) throw new ORPCError('BAD_REQUEST', { message: 'The verified total may not exceed ₹1,00,00,000 per booking' })
        if (b.updatedAt.getTime() !== input.expectedUpdatedAt.getTime())
            fail('The booking changed. Reload it first.')
        if (b.charges.length)
            fail('Void the active charge before correcting its price')
        await repo.correct(b.id, {
            actualUnitPriceOverride: input.actualUnitPrice, correctionReason: input.reason, correctedAt: new Date(), correctedById: viewer.employeeId
        }, viewer.employeeId, tx)
        return {
            id: b.id
        }
    })
}
async function releaseData(ids: number[], viewer: CurrentUser, db?: DbClient) {
    const unique = [...new Set(ids)], rows = await repo.selected(unique, scopeOf(viewer, 'CANTEEN', 'WRITE'), db)
    if (rows.length !== unique.length)
        throw new ORPCError('NOT_FOUND', {
            message: 'Some bookings cannot be released within your access'
        })
    const policies = await repo.allPolicies(db)
    for (const b of rows) {
        notOwn(viewer, b.employeeId)
        const v = valuation(b, policies)
        if (v.charge || v.price.issue)
            fail(v.price.issue ?? 'A charge is already released')
    }
    const valued = rows.map(b => ({
        booking: b, ...valuation(b, policies)
    }))
    return {
        valued, token: hash(JSON.stringify(valued.map(v => [v.booking.id, v.booking.updatedAt, v.policy?.id, v.price])))
    }
}
export async function previewRelease(ids: number[], viewer: CurrentUser) {
    const p = await releaseData(ids, viewer)
    return {
        reviewToken: p.token, count: p.valued.length, basis: fromPaise(p.valued.reduce((n, v) => n + toPaise(v.price.basis ?? 0), 0)), amount: fromPaise(p.valued.reduce((n, v) => n + toPaise(v.price.amount ?? 0), 0)), items: p.valued.slice(0, 50).map(v => ({
            id: v.booking.id, employee: employeesService.fullName(v.booking.employee), employeeCode: v.booking.employee.employeeCode, food: v.booking.foodType, quantity: v.booking.quantity, basis: v.price.basis, amount: v.price.amount, mode: v.policy!.mode
        }))
    }
}
export async function release(input: z.infer<typeof releaseInput>, viewer: CurrentUser) {
    return prisma.$transaction(async (tx) => {
        await repo.lock(tx)
        const p = await releaseData(input.ids, viewer, tx)
        if (p.token !== input.reviewToken)
            fail('The charges changed since review. Check them again.')
        for (const v of p.valued)
            await repo.createCharge({
                bookingId: v.booking.id, revision: await repo.nextRevision(v.booking.id, tx), policyId: v.policy!.id, basisAmount: v.price.basis, amount: v.price.amount!, currency: 'INR', releasedAt: new Date(), releasedById: viewer.employeeId
            }, viewer.employeeId, tx)
        return {
            released: p.valued.length
        }
    }, {
        timeout: 120000
    })
}
let payrollHook: ((memberId: number, viewer: CurrentUser, db: DbClient) => Promise<void>) | undefined
export function registerPayrollHook(hook: NonNullable<typeof payrollHook>) {
    payrollHook = hook
}
export async function voidCharge(id: number, expectedChargeId: number, reason: string, viewer: CurrentUser) {
    return prisma.$transaction(async (tx) => {
        await repo.lock(tx)
        const b = await repo.find(id, scopeOf(viewer, 'CANTEEN', 'WRITE'), tx)
        if (!b)
            throw new ORPCError('NOT_FOUND', {
                message: 'No accessible booking found'
            })
        notOwn(viewer, b.employeeId)
        const c = b.charges[0]
        if (!c)
            fail('No active charge to void')
        if (c.id !== expectedChargeId) fail('The released charge changed. Reload its details before voiding.')
        if (c.payrollRunEmployeeId) {
            assertWholeSlice(viewer, 'PAYROLL', slice(b.companyId), 'Changing a payroll-linked canteen charge')
            if (!payrollHook)
                fail('Payroll source controls are unavailable')
            await payrollHook(c.payrollRunEmployeeId, viewer, tx)
        }
        await repo.voidCharge(c.id, reason, viewer.employeeId, tx)
        return {
            voided: true
        }
    })
}
// Called only inside an authorized whole-company payroll transaction. Released sources are unaffected by later policy edits.
export async function takeDeductions(companyId: number, members: {
    id: number
    employeeId: number
}[], until: Date, actorId: ActorId, tx: DbClient) {
    await repo.lock(tx)
    const rows = await repo.payables(companyId, members.map(p => p.employeeId), members.map(p => p.id), until, tx)
    const result: {
        personId: number
        salaryComponentId: number
        amount: number
        currency: string
    }[] = []
    for (const r of rows) {
        if (r.amount.toNumber() === 0)
            continue
        const member = members.find(m => m.employeeId === r.booking.employeeId)!
        if (!r.policy.deductionComponentId)
            fail('A canteen charge has no deduction component')
        if (!await repo.reserve(r.id, member.id, actorId, tx))
            fail('Another payroll reserved a canteen charge')
        result.push({
            personId: member.id, salaryComponentId: r.policy.deductionComponentId, amount: r.amount.toNumber(), currency: r.currency
        })
    }
    return result
}
// A person whose whole salary is held back leaves the draft run (the user, 2026-12-31): what the run had taken for them is free
// again, for the run that pays them later.
export async function releaseFor(memberIds: number[], actorId: ActorId, tx: DbClient) {
    await repo.lock(tx)
    await repo.release(memberIds, actorId, tx)
}
export function pendingForPayroll(companyId: number, employeeIds: number[], until: Date, db?: DbClient) {
    return repo.pending(companyId, employeeIds, until, db)
}
export async function assertTransferReady(employeeId: number, companyId: number, db: DbClient) {
    await repo.lock(db)
    if (await repo.transferPending(employeeId, companyId, db))
        fail('Review canteen usage and finalize source-company payroll deductions before transferring this employee')
}
export async function isManagedComponent(id: number) {
    return (await repo.allPolicies()).some(p => p.deductionComponentId === id)
}
export async function importHistory(viewer: CurrentUser) {
    return repo.importHistory(whole(viewer, 'READ') ? null : viewer.employeeId)
}
export async function downloadOriginal(id: number, viewer: CurrentUser) {
    if (!whole(viewer, 'READ'))
        throw new ORPCError('FORBIDDEN', {
            message: 'The original workbook requires group-wide Canteen View because it may include other companies'
        })
    const source = await repo.findImport(id)
    if (!source)
        throw new ORPCError('NOT_FOUND', {
            message: 'Import not found'
        })
    return new File([new Uint8Array(await readStoredFile(source.fileStorageKey))], source.fileName, {
        type: MIME
    })
}
export const lockSources = repo.lock
// Of these people, who has meals payroll has not deducted (paid outside HRMS, 2026-12-31) - the payroll service chose them
export async function notDeductedFor(employeeIds: number[]) {
    return new Set((await repo.notDeducted(employeeIds)).map(r => r.employeeId))
}
