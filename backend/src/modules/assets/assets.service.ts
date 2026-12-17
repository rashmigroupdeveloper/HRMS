import { ORPCError } from '@orpc/server'
import { z } from 'zod'
import { assertGroupWide, assertWholeSlice, levelOver, scopeOf } from '#core/auth/scope'
import { assertAccess, assertSelfService } from '#core/auth/access'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { saveFile, readStoredFile, deleteFile } from '#core/storage/file-storage'
import { detectFileType } from '#shared/utils/file-type'
import { today } from '#shared/utils/dates'
import { reportFile, reportSheet } from '#core/excel/report'
import { employeesService } from '#modules/employees'
import { companiesService, plantsService } from '#modules/organization'
import * as repository from './assets.repository.js'
import * as schema from './assets.schema.js'

const notFound = () => new ORPCError('NOT_FOUND', { message: 'Asset not found within your store access' })
const stockSlice = (companyId: number, plantId: number | null = null) => ({ companyId, plantId, departmentId: null })
const nameOf = (p: { firstName: string; middleName: string | null; lastName: string | null }) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ')
let custodyChanged: ((employeeId: number, actorId: ActorId, tx: DbClient) => Promise<void>) | undefined
export function registerCustodyChanged(callback: NonNullable<typeof custodyChanged>) { custodyChanged = callback }
export const lockCustody = repository.lockCustody
export const heldForExit = repository.heldForExit
async function changed(employeeId: number | null, actorId: ActorId, tx: DbClient) { if (employeeId !== null && custodyChanged) await custodyChanged(employeeId, actorId, tx) }
function canStore(viewer: CurrentUser, a: { companyId: number; plantId: number }, write = false) { const level = levelOver(viewer, 'ASSETS', stockSlice(a.companyId, a.plantId)); return write ? level === 'WRITE' : level !== undefined }
async function unitFor(viewer: CurrentUser, id: number, write = false, db?: DbClient) {
  const a = await repository.findAsset(id, db)
  if (!a || !canStore(viewer, a)) throw notFound()
  if (write && (!canStore(viewer, a, true) || !viewer.isSuperAdmin && viewer.activeRoleId !== a.category.managingRoleId)) throw new ORPCError('FORBIDDEN', { message: 'This store needs Assets Edit' })
  return a
}
function publicUnit(a: NonNullable<Awaited<ReturnType<typeof repository.findAsset>>>) {
  const { imageStorageKey, assignments, _count, ...row } = a
  const holder = assignments[0]
  return { ...row, hasImage: imageStorageKey !== null, holder: holder ? { assignmentId: holder.id, ...(holder.employee ? { employeeCode: holder.employee.employeeCode, name: nameOf(holder.employee), leavingOn: holder.employee.dateOfLeaving } : { employeeCode: null, name: holder.thirdPartyName!, leavingOn: null }), issuedAt: holder.issuedAt, acknowledgedAt: holder.acknowledgedAt } : null, historyCount: _count.assignments, availability: a.serviceState === 'IN_SERVICE' ? holder ? 'ASSIGNED' as const : a.condition === 'GOOD' ? 'STOCK' as const : 'INSPECTION' as const : a.serviceState }
}
export async function setup(viewer: CurrentUser) {
  assertAccess(viewer.access, 'ASSETS', 'READ')
  const [companies, plants, categories, roles] = await Promise.all([companiesService.listCompanies(), plantsService.listPlants(undefined), repository.categories(), repository.roles()])
  return { companies: companies.filter(c => levelOver(viewer, 'ASSETS', stockSlice(c.id)) !== undefined || plants.some(p => p.company.id === c.id && canStore(viewer, { companyId: c.id, plantId: p.id }))).map(c => ({ id: c.id, code: c.code, name: c.name, canConfigure: levelOver(viewer, 'ASSETS', stockSlice(c.id)) === 'WRITE' })), plants: plants.filter(p => canStore(viewer, { companyId: p.company.id, plantId: p.id })).map(p => ({ id: p.id, companyId: p.company.id, name: p.name, canWrite: canStore(viewer, { companyId: p.company.id, plantId: p.id }, true) })), categories: categories.filter(c => c.companyId === null || levelOver(viewer, 'ASSETS', stockSlice(c.companyId)) !== undefined || plants.some(p => p.company.id === c.companyId && canStore(viewer, { companyId: c.companyId!, plantId: p.id }))).map(c => ({ ...c, canManage: viewer.isSuperAdmin || viewer.activeRoleId === c.managingRoleId })), roles, canConfigureGroup: levelOver(viewer, 'ASSETS', { companyId: null, plantId: null, departmentId: null }) === 'WRITE' }
}
export async function saveCategory(viewer: CurrentUser, input: z.infer<typeof schema.categoryInput>) {
  const check = (id: number | null) => id === null ? assertGroupWide(viewer, 'ASSETS', 'Shared asset categories') : assertWholeSlice(viewer, 'ASSETS', stockSlice(id), 'Asset categories')
  check(input.companyId)
  if (input.id) { const old = await repository.findCategory(input.id); if (!old) throw new ORPCError('NOT_FOUND'); check(old.companyId); if (old.companyId !== input.companyId) throw new ORPCError('CONFLICT', { message: 'Create a category in the new scope rather than moving an existing category' }) }
  if (!(await repository.roles()).some(r => r.id === input.managingRoleId)) throw new ORPCError('BAD_REQUEST', { message: 'The managing role needs Assets Edit' })
  const { id, expectedUpdatedAt, ...data } = input
  return prisma.$transaction(async tx => {
    if (id) {
      await repository.lockCategory(id, tx)
      const old = await repository.findCategory(id, tx)
      if (!old || !expectedUpdatedAt || old.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new ORPCError('CONFLICT', { message: 'This category changed. Reopen it before saving.' })
      if (old && (old.returnRequired !== data.returnRequired || old.clearanceStage !== data.clearanceStage) && await repository.hasCustody(id, tx)) throw new ORPCError('CONFLICT', { message: 'Issued categories retain their return rules. Create a new category for changed rules' })
    }
    return repository.saveCategory(id, data, viewer.employeeId, tx)
  })
}
export async function list(viewer: CurrentUser, input: z.infer<typeof schema.listInput>) {
  assertAccess(viewer.access, 'ASSETS', 'READ')
  const [rows, total, groups] = await repository.list(scopeOf(viewer, 'ASSETS'), input)
  return { items: rows.map(publicUnit), total, page: input.page, summary: groups.map(g => ({ state: g.serviceState, count: g._count })) }
}
export async function get(viewer: CurrentUser, id: number, historyPage = 1, maintenancePage = 1) {
  const a = await unitFor(viewer, id)
  const [[history, historyTotal], [maintenance, maintenanceTotal]] = await Promise.all([repository.historyPage(scopeOf(viewer, 'ASSETS'), id, historyPage), repository.maintenancePage(id, maintenancePage)])
  const actor = await employeesService.lookupPeople([...history.flatMap(h => [h.issuedById, h.returnedById, h.writtenOffById, h.acknowledgedById]), ...maintenance.flatMap(m => [m.createdById, m.resolvedById])])
  const people = history.map(h => ({ id: h.id, issuedAt: h.issuedAt, issuedBy: actor(h.issuedById), returnedBy: actor(h.returnedById), acknowledgedBy: actor(h.acknowledgedById), writtenOffBy: actor(h.writtenOffById), issueNote: h.issueNote, returnedAt: h.returnedAt, returnCondition: h.returnCondition, returnNote: h.returnNote, writtenOffAt: h.writtenOffAt, writeOffReason: h.writeOffReason, acknowledgedAt: h.acknowledgedAt, holder: h.employee ? { name: nameOf(h.employee), employeeCode: h.employee.employeeCode, leavingOn: h.employee.dateOfLeaving } : { name: h.thirdPartyName!, employeeCode: null, leavingOn: null } }))
  return { ...publicUnit(a), canEdit: canStore(viewer, a, true) && (viewer.isSuperAdmin || viewer.activeRoleId === a.category.managingRoleId), history: people, historyTotal, historyPage, maintenanceTotal, maintenancePage, maintenance: maintenance.map(({ createdById, resolvedById, ...m }) => ({ ...m, recordedBy: actor(createdById), resolvedBy: actor(resolvedById), cost: m.cost === null ? null : Number(m.cost) })) }
}
export async function save(viewer: CurrentUser, input: z.infer<typeof schema.assetInput>) {
  assertAccess(viewer.access, 'ASSETS', 'WRITE')
  if (!canStore(viewer, input, true)) throw new ORPCError('FORBIDDEN', { message: 'Assets Edit must cover the whole destination plant' })
  const plant = await repository.findPlant(input.plantId)
  const category = await repository.findCategory(input.categoryId)
  if (!plant?.isActive || plant.companyId !== input.companyId || !category?.isActive || category.companyId !== null && category.companyId !== input.companyId) throw new ORPCError('BAD_REQUEST', { message: 'Choose an active plant and an applicable category for this company' })
  if (!viewer.isSuperAdmin && viewer.activeRoleId !== category.managingRoleId) throw new ORPCError('FORBIDDEN', { message: 'Switch to the category managing role to change its units' })
  const { id, expectedUpdatedAt, ...data } = input
  return prisma.$transaction(async tx => {
    if (!id) {
      const a = await repository.createAsset({ ...data, serviceState: data.condition === 'DAMAGED' ? 'REPAIR' : 'IN_SERVICE' }, viewer.employeeId, tx)
      if (data.condition === 'DAMAGED') await repository.createMaintenance({ assetId: a.id, kind: 'DAMAGE', description: data.description || 'Recorded damaged at registration; inspection required' }, viewer.employeeId, tx)
      return publicUnit(a)
    }
    await repository.lockAsset(id, tx)
    const old = await unitFor(viewer, id, true, tx)
    if (!expectedUpdatedAt || old.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new ORPCError('CONFLICT', { message: 'This unit changed. Reopen it before saving.' })
    if (old._count.assignments && old.assetTag !== data.assetTag) throw new ORPCError('CONFLICT', { message: 'An issued asset tag is a permanent identity' })
    if (old.assignments.length && (old.companyId !== data.companyId || old.plantId !== data.plantId || old.categoryId !== data.categoryId)) throw new ORPCError('CONFLICT', { message: 'Return the unit before changing its store or category' })
    return publicUnit(await repository.updateAsset(id, data, viewer.employeeId, tx))
  })
}
export async function assignees(viewer: CurrentUser, search: string) { assertAccess(viewer.access, 'ASSETS', 'WRITE'); return (await repository.assignees(scopeOf(viewer, 'ASSETS', 'WRITE'), search)).map(p => ({ employeeCode: p.employeeCode, name: nameOf(p) })) }
// The issue itself, inside the caller's transaction: the locks (holder, unit, category - always in this order), then every
// check again on what the locks protect, then the custody record. One copy for the Assets page and a joining task.
type Holder = NonNullable<Awaited<ReturnType<typeof repository.findAssignee>>>
async function issueIn(viewer: CurrentUser, input: { id: number; thirdPartyName?: string | undefined; thirdPartyOrg?: string | undefined; note?: string | undefined }, p: Holder | null, tx: DbClient) {
  if (p) await repository.lockCustody(p.id, tx)
  await repository.lockAsset(input.id, tx)
  const initial = await repository.findAsset(input.id, tx)
  if (initial) await repository.lockCategory(initial.categoryId, tx)
  const a = await unitFor(viewer, input.id, true, tx)
  if (a.serviceState !== 'IN_SERVICE' || a.condition !== 'GOOD' || a.assignments.length) throw new ORPCError('CONFLICT', { message: 'Only a serviceable, unassigned unit can be issued' })
  if (!a.category.isActive) throw new ORPCError('CONFLICT', { message: 'This category is retired' })
  const fresh = p ? await repository.findAssignee(scopeOf(viewer, 'ASSETS', 'WRITE'), p.employeeCode, tx) : null
  if (p && (!fresh || !['ACTIVE', 'ON_NOTICE'].includes(fresh.status) || fresh.dateOfLeaving && fresh.dateOfLeaving < today())) throw new ORPCError('CONFLICT', { message: 'The employee has left or changed placement. Review the allocation.' })
  const assignment = await repository.createAssignment({ assetId: a.id, companyId: a.companyId, plantId: a.plantId, employeeId: p?.id ?? null, thirdPartyName: input.thirdPartyName ?? null, thirdPartyOrg: input.thirdPartyOrg ?? null, issuedAt: new Date(), issuedById: viewer.employeeId, issueNote: input.note ?? null }, viewer.employeeId, tx)
  await repository.updateAsset(a.id, {}, viewer.employeeId, tx)
  await changed(p?.id ?? null, viewer.employeeId, tx)
  return assignment
}
export async function issue(viewer: CurrentUser, input: z.infer<typeof schema.issueInput>) {
  await unitFor(viewer, input.id, true)
  const p = input.employeeCode ? await repository.findAssignee(scopeOf(viewer, 'ASSETS', 'WRITE'), input.employeeCode.toUpperCase()) : null
  if (input.employeeCode && !p) throw new ORPCError('NOT_FOUND', { message: 'Employee not found within your Assets scope' })
  await prisma.$transaction(tx => issueIn(viewer, input, p, tx))
  return get(viewer, input.id)
}

// --- For joining tasks (the user, 2026-12-17): a task that hands over a unit of the stock ---

// The active categories a joining task type can name, by code: a company's own category with the same code is the same
// item (each row keeps its own managing role). No people.
export async function listCategoryChoices(db?: DbClient) {
  return (await repository.categories(undefined, db)).filter(c => c.isActive).map(c => ({ code: c.code, name: c.name, companyId: c.companyId, managingRole: c.managingRole }))
}

// A joining task hands over a unit: the SAME authority and checks as issuing on the Assets page - the viewer's active role
// manages the unit's category, with Assets Edit over its store and covering the employee - inside the task's transaction,
// so the custody record and the task's "done" are saved together or not at all. `categoryCodes`: what the task takes.
// The service of the task has checked who may act on it; this checks the stock. Returns the custody record's id.
export async function issueForTask(viewer: CurrentUser, input: { assetId: number; employeeCode: string; categoryCodes: string[]; note: string }, tx: DbClient) {
  const unit = await unitFor(viewer, input.assetId, false, tx)
  if (!input.categoryCodes.includes(unit.category.code)) throw new ORPCError('BAD_REQUEST', { message: `${unit.assetTag} is a ${unit.category.name} - this task takes ${input.categoryCodes.join(' / ') || 'no category'}` })
  if (!canStore(viewer, unit, true) || !viewer.isSuperAdmin && viewer.activeRoleId !== unit.category.managingRoleId) {
    throw new ORPCError('FORBIDDEN', { message: `Handing over a ${unit.category.name} needs the "${unit.category.managingRole.name}" role active, with IT & workplace assets: Edit over its store` })
  }
  const p = await repository.findAssignee(scopeOf(viewer, 'ASSETS', 'WRITE'), input.employeeCode, tx)
  if (!p) throw new ORPCError('FORBIDDEN', { message: 'Your IT & workplace assets: Edit does not cover this employee' })
  return (await issueIn(viewer, { id: input.assetId, note: input.note }, p, tx)).id
}

// The units behind custody records another module links to (a joining task's own): what was handed over and whether it
// is still out. Unit identity only - the holder is the caller's own subject, already checked there.
export async function describeAssignments(ids: number[], db?: DbClient) {
  const rows = ids.length ? await repository.assignmentUnits(ids, db) : []
  const byId = new Map(rows.map(r => [r.id, { assignmentId: r.id, assetId: r.asset.id, assetTag: r.asset.assetTag, serialNumber: r.asset.serialNumber, brand: r.asset.brand, model: r.asset.model, category: r.asset.category.name, issuedAt: r.issuedAt, returnedAt: r.returnedAt, writtenOffAt: r.writtenOffAt }]))
  return (id: number | null) => (id === null ? null : byId.get(id) ?? null)
}
export async function recordReturn(viewer: CurrentUser, input: z.infer<typeof schema.returnInput>) {
  const found = await repository.findAssignment(input.id)
  if (!found) throw notFound()
  await unitFor(viewer, found.assetId, true)
  await prisma.$transaction(async tx => {
    if (found.employeeId) await repository.lockCustody(found.employeeId, tx)
    await repository.lockAsset(found.assetId, tx)
    const a = await repository.findAssignment(input.id, tx)
    if (!a || a.returnedAt || a.writtenOffAt) throw new ORPCError('CONFLICT', { message: 'This custody record is already closed' })
    await unitFor(viewer, a.assetId, true, tx)
    if (input.condition === 'MISSING') {
      await repository.updateAsset(a.assetId, { serviceState: 'LOST' }, viewer.employeeId, tx)
      const open = await repository.openMaintenance(a.assetId, tx)
      if (!open.some(m => m.kind === 'LOSS' && !m.resolvedAt)) await repository.createMaintenance({ assetId: a.assetId, kind: 'LOSS', description: input.note }, viewer.employeeId, tx)
    } else {
      await repository.updateAssignment(a.id, { returnedAt: new Date(), returnedById: viewer.employeeId, returnCondition: input.condition, returnNote: input.note }, viewer.employeeId, tx)
      const open = await repository.openMaintenance(a.assetId, tx)
      for (const m of open.filter(m => !m.resolvedAt && m.kind === 'LOSS')) await repository.updateMaintenance(m.id, { resolvedAt: new Date(), resolvedById: viewer.employeeId, resolution: 'Unit physically recovered' }, viewer.employeeId, tx)
      const repair = input.condition === 'DAMAGED' || open.some(m => !m.resolvedAt && m.kind !== 'LOSS')
      await repository.updateAsset(a.assetId, { condition: input.condition, serviceState: repair ? 'REPAIR' : 'IN_SERVICE' }, viewer.employeeId, tx)
      if (input.condition === 'DAMAGED') await repository.createMaintenance({ assetId: a.assetId, kind: 'DAMAGE', description: input.note }, viewer.employeeId, tx)
    }
    await changed(a.employeeId, viewer.employeeId, tx)
  })
  return get(viewer, found.assetId)
}
export async function logMaintenance(viewer: CurrentUser, input: z.infer<typeof schema.maintenanceInput>) {
  await unitFor(viewer, input.id, true)
  await prisma.$transaction(async tx => { await repository.lockAsset(input.id, tx); const a = await unitFor(viewer, input.id, true, tx); if (a.serviceState === 'LOST' && input.kind !== 'LOSS') throw new ORPCError('CONFLICT', { message: 'Physically recover the missing unit before sending it to repair' }); await repository.createMaintenance({ assetId: input.id, kind: input.kind, description: input.description, scheduledFor: input.scheduledFor }, viewer.employeeId, tx); await repository.updateAsset(input.id, { serviceState: input.kind === 'LOSS' ? 'LOST' : 'REPAIR' }, viewer.employeeId, tx) })
  return get(viewer, input.id)
}
export async function resolveMaintenance(viewer: CurrentUser, input: z.infer<typeof schema.resolveMaintenanceInput>) {
  const m = await repository.findMaintenance(input.id)
  if (!m) throw notFound()
  await unitFor(viewer, m.assetId, true)
  await prisma.$transaction(async tx => {
    await repository.lockAsset(m.assetId, tx)
    const fresh = await repository.findMaintenance(m.id, tx)
    if (fresh?.resolvedAt) throw new ORPCError('CONFLICT', { message: 'This repair is already resolved' })
    const a = await unitFor(viewer, m.assetId, true, tx)
    if (a.serviceState === 'LOST') throw new ORPCError('CONFLICT', { message: 'Record physical recovery before closing loss maintenance' })
    if (a.assignments.length) throw new ORPCError('CONFLICT', { message: 'Receive or write off the active custody first' })
    await repository.updateMaintenance(m.id, { resolution: input.resolution, resolvedAt: new Date(), resolvedById: viewer.employeeId, cost: input.cost, currency: input.currency }, viewer.employeeId, tx)
    const open = (await repository.openMaintenance(m.assetId, tx)).some(item => !item.resolvedAt)
    await repository.updateAsset(m.assetId, { serviceState: input.outcome === 'RETIRED' ? 'RETIRED' : open ? 'REPAIR' : 'IN_SERVICE', ...(input.outcome === 'IN_SERVICE' && !open ? { condition: 'GOOD' as const } : {}) }, viewer.employeeId, tx)
  })
  return get(viewer, m.assetId)
}
export async function own(viewer: CurrentUser) { assertSelfService(viewer); return (await repository.ownAssignments(viewer.employeeId)).map(a => ({ id: a.id, asset: a.returnedAt || a.writtenOffAt ? { ...a.asset, serialNumber: null, warrantyUntil: null, condition: null } : a.asset, issuedAt: a.issuedAt, acknowledgedAt: a.acknowledgedAt, returnedAt: a.returnedAt, returnCondition: a.returnCondition, writtenOffAt: a.writtenOffAt, canAcknowledge: !a.acknowledgedAt && !a.returnedAt && !a.writtenOffAt })) }
export async function acknowledge(viewer: CurrentUser, id: number) { assertSelfService(viewer); await prisma.$transaction(async tx => { await repository.lockCustody(viewer.employeeId, tx); const a = await repository.findAssignment(id, tx); if (!a || a.employeeId !== viewer.employeeId) throw notFound(); if (a.returnedAt || a.writtenOffAt || a.acknowledgedAt) throw new ORPCError('CONFLICT', { message: 'This receipt is already acknowledged or the custody is closed' }); await repository.updateAssignment(id, { acknowledgedAt: new Date(), acknowledgedById: viewer.employeeId }, viewer.employeeId, tx) }); return own(viewer) }
export async function image(viewer: CurrentUser, id: number) { const a = await unitFor(viewer, id); if (!a.imageStorageKey) throw new ORPCError('NOT_FOUND', { message: 'No product photo selected' }); const bytes = await readStoredFile(a.imageStorageKey); return new File([new Uint8Array(bytes)], 'product-image', { type: detectFileType(bytes) ?? 'application/octet-stream' }) }
async function storeImage(viewer: CurrentUser, id: number, bytes: Uint8Array, sourceUrl: string | null) {
  const a = await unitFor(viewer, id, true); const type = detectFileType(bytes)
  if (bytes.byteLength > 4 * 1024 * 1024 || type !== 'image/png' && type !== 'image/jpeg') throw new ORPCError('BAD_REQUEST', { message: 'Choose a PNG or JPEG product photo up to 4 MB' })
  const key = await saveFile({ area: 'assets', owner: [a.assetTag], what: 'PRODUCT' }, type, bytes)
  try { await prisma.$transaction(async tx => { await repository.lockAsset(id, tx); await unitFor(viewer, id, true, tx); await repository.updateAsset(id, { imageStorageKey: key, imageSourceUrl: sourceUrl }, viewer.employeeId, tx) }) } catch (error) { await deleteFile(key); throw error }
  return get(viewer, id)
}
export async function uploadImage(viewer: CurrentUser, input: z.infer<typeof schema.uploadInput>) { return storeImage(viewer, input.id, new Uint8Array(await input.file.arrayBuffer()), input.sourceUrl ?? null) }
export async function removeImage(viewer: CurrentUser, id: number) { await unitFor(viewer, id, true); await prisma.$transaction(async tx => { await repository.lockAsset(id, tx); await unitFor(viewer, id, true, tx); await repository.updateAsset(id, { imageStorageKey: null, imageSourceUrl: null }, viewer.employeeId, tx) }); return get(viewer, id) }
const wikiSchema = z.object({ query: z.object({ pages: z.record(z.string(), z.object({ title: z.string(), imageinfo: z.array(z.object({ url: z.url(), thumburl: z.url().optional(), descriptionurl: z.url(), mime: z.string(), extmetadata: z.record(z.string(), z.object({ value: z.string() })) })).optional() })) }).optional() })
async function lookupImages(params: Record<string, string>) {
  const url = new URL('https://commons.wikimedia.org/w/api.php'); url.search = new URLSearchParams({ action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '800', ...params }).toString()
  try { const response = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'HRMS-Inventory-Image-Lookup/1.0' }, redirect: 'error' }); if (!response.ok) throw new Error('Lookup failed'); const result = wikiSchema.parse(await response.json()); return Object.values(result.query?.pages ?? {}).flatMap(p => { const i = p.imageinfo?.[0]; const license = i?.extmetadata.LicenseShortName?.value ?? ''; return i && /^(CC0|Public domain)/i.test(license) && ['image/png', 'image/jpeg'].includes(i.mime) && new URL(i.thumburl ?? i.url).hostname === 'upload.wikimedia.org' && new URL(i.descriptionurl).hostname === 'commons.wikimedia.org' ? [{ title: p.title, url: i.thumburl ?? i.url, sourceUrl: i.descriptionurl, license }] : [] }) } catch { throw new ORPCError('SERVICE_UNAVAILABLE', { message: 'Product photo search is unavailable. You can upload a photo instead.' }) }
}
export async function imageSuggestions(viewer: CurrentUser, query: string) { assertAccess(viewer.access, 'ASSETS', 'WRITE'); return lookupImages({ generator: 'search', gsrsearch: query, gsrnamespace: '6', gsrlimit: '20' }) }
export async function selectImage(viewer: CurrentUser, input: z.infer<typeof schema.selectImageInput>) {
  await unitFor(viewer, input.id, true)
  const selected = (await lookupImages({ titles: input.title }))[0]
  if (!selected) throw new ORPCError('BAD_REQUEST', { message: 'This image is not an eligible public-domain PNG/JPEG. Upload an authorised image instead.' })
  const response = await fetch(selected.url, { signal: AbortSignal.timeout(10000), redirect: 'error' })
  if (!response.ok || !response.body) throw new ORPCError('SERVICE_UNAVAILABLE', { message: 'The product image could not be downloaded' })
  const reader = response.body.getReader(), parts: Uint8Array[] = []; let size = 0
  while (true) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new ORPCError('BAD_REQUEST', { message: 'Choose an image smaller than 4 MB' }) } parts.push(value) }
  const bytes = new Uint8Array(size); let offset = 0; for (const part of parts) { bytes.set(part, offset); offset += part.byteLength }
  return storeImage(viewer, input.id, bytes, selected.sourceUrl)
}
export async function exportRegister(viewer: CurrentUser, input: z.infer<typeof schema.listInput>) {
  assertAccess(viewer.access, 'ASSETS', 'READ'); const [assets, total] = await repository.list(scopeOf(viewer, 'ASSETS'), { ...input, page: 1 }, 20001)
  if (total > 20000) throw new ORPCError('BAD_REQUEST', { message: 'Narrow the export to 20,000 units or fewer' })
  const rows = assets.map(publicUnit)
  return reportFile([reportSheet('Assets', rows, [{ header: 'Asset tag', value: a => a.assetTag, text: true }, { header: 'Serial number', value: a => a.serialNumber, text: true }, { header: 'Company', value: a => a.company.name, width: 30 }, { header: 'Plant', value: a => a.plant.name }, { header: 'Category', value: a => a.category.name }, { header: 'Brand', value: a => a.brand }, { header: 'Model', value: a => a.model }, { header: 'State', value: a => a.availability }, { header: 'Holder', value: a => a.holder?.name, width: 28 }, { header: 'Employee code', value: a => a.holder?.employeeCode, text: true }, { header: 'Last working day', value: a => a.holder?.leavingOn, date: true }, { header: 'Issued', value: a => a.holder?.issuedAt, dateTime: true }, { header: 'Warranty until', value: a => a.warrantyUntil, date: true }])], { title: 'Asset register', preparedBy: viewer.name, coverage: 'Scoped company/plant inventory and minimal custody identity; no salary or private HR feedback.', filters: [{ label: 'View', value: input.view }, { label: 'Search', value: input.search ?? 'All' }] }, 'assets')
}

// Internal Finance approval boundary; this never marks a missing unit as returned or makes it available.
export async function closeAcceptedRecovery(assignmentId: number, reason: string, actorId: ActorId, tx: DbClient) {
  const a = await repository.findAssignment(assignmentId, tx)
  if (!a || a.returnedAt || a.writtenOffAt) return
  await repository.lockAsset(a.assetId, tx)
  await repository.updateAssignment(a.id, { writtenOffAt: new Date(), writtenOffById: actorId, writeOffReason: reason }, actorId, tx)
  await repository.updateAsset(a.assetId, { serviceState: 'LOST' }, actorId, tx)
}

export async function recover(viewer: CurrentUser, input: z.infer<typeof schema.recoverInput>) {
  await unitFor(viewer, input.id, true)
  await prisma.$transaction(async tx => {
    await repository.lockAsset(input.id, tx)
    const a = await unitFor(viewer, input.id, true, tx)
    if (a.serviceState !== 'LOST' || a.assignments.length) throw new ORPCError('CONFLICT', { message: 'Use the current custody return when a holder is still recorded' })
    const open = await repository.openMaintenance(a.id, tx)
    for (const m of open.filter(m => m.kind === 'LOSS' && !m.resolvedAt)) await repository.updateMaintenance(m.id, { resolvedAt: new Date(), resolvedById: viewer.employeeId, resolution: input.note }, viewer.employeeId, tx)
    const repair = input.condition === 'DAMAGED' || open.some(m => !m.resolvedAt && m.kind !== 'LOSS')
    await repository.updateAsset(a.id, { condition: input.condition, serviceState: repair ? 'REPAIR' : 'IN_SERVICE' }, viewer.employeeId, tx)
    await repository.createMaintenance({ assetId: a.id, kind: input.condition === 'DAMAGED' ? 'DAMAGE' : 'INCIDENT', description: `Physical recovery after closed custody: ${input.note}`, ...(input.condition === 'GOOD' ? { resolvedAt: new Date(), resolvedById: viewer.employeeId, resolution: 'Physically recovered and inspected' } : {}) }, viewer.employeeId, tx)
  })
  return get(viewer, input.id)
}
