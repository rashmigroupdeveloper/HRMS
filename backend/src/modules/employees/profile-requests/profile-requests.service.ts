import { inSelfService, assertSelfService } from '#core/auth/access'
import { hasLevelAt, scopeOf } from '#core/auth/scope'
import { stableJson } from '#core/audit/hash'
import { decrypt, encrypt, fingerprint, last4 } from '#core/crypto/encryption'
import {
  Prisma,
  prisma,
  type ActorId,
  type DbClient,
  type FamilyRelationship,
  type Gender,
  type JoiningType,
  type MaritalStatus,
  type NominationScheme,
  type ProfileChangeSection,
} from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import { familyMemberSchema, nomineesSchema } from '../employees.schema.js'
import { fullName } from '../employees.service.js'
import * as formRepository from '../form/form.repository.js'
import * as repository from './profile-requests.repository.js'
import type { LiveProfileState, ProfileChangeRequestRow } from './profile-requests.repository.js'
import { gratuityChangeSchema, listProfileRequestsInput, submitProfileChangeInput } from './profile-requests.schema.js'

// Employee self-service change requests for Family details & Nominees / Gratuity Form F (BACKLOG 32.4, 2026-11-30).
// Snapshots are encrypted end-to-end with core/crypto/encryption; canonical EmployeeFamilyMember / EmployeeNominee /
// Gratuity declarations only mutate inside the final approval transaction once beforeHash & all current statutory /
// marital / minor-guardian rules still pass cleanly. Never logs plaintext family members or Aadhaar values.

type SubmitInput = z.infer<typeof submitProfileChangeInput>

type StoredFamilyMember = {
  name: string
  relationship: FamilyRelationship
  gender?: Gender
  dateOfBirth?: string
  aadhaarEncrypted?: string
  aadhaarLast4?: string
  preExistingDisease?: string
  livesWithEmployee?: boolean
  residenceTown?: string
  residenceState?: string
}

type StoredFamilySnapshot = {
  maritalStatus: MaritalStatus | null
  familyMembers: StoredFamilyMember[]
}

type StoredNominee = {
  scheme: NominationScheme
  name: string
  relationship: string
  dateOfBirth?: string
  address?: string
  sharePercent?: number
  guardianName?: string
  guardianAddress?: string
}

type StoredGratuity = {
  gratuityParentsNotDependent?: boolean
  gratuityHusbandsParentsNotDependent?: boolean
  gratuityHusbandExcludedOn?: string
}

type StoredNomineesSnapshot = {
  joiningType: JoiningType
  gender: Gender | null
  maritalStatus: MaritalStatus | null
  esicApplicable: boolean
  familyMembers: { name: string; relationship: FamilyRelationship }[]
  nominees: StoredNominee[]
  gratuity: StoredGratuity | null
}

export type PublicFamilyMember = Omit<StoredFamilyMember, 'aadhaarEncrypted'>
export type PublicDiffField = { field: string; label: string; before: string | null; after: string | null }
export type FamilyDiffItem = {
  kind: 'ADDED' | 'REMOVED' | 'UPDATED' | 'UNCHANGED'
  name: string
  relationship: FamilyRelationship
  before: PublicFamilyMember | null
  proposed: PublicFamilyMember | null
  changes: PublicDiffField[]
}
export type NomineeDiffItem = {
  kind: 'ADDED' | 'REMOVED' | 'UPDATED' | 'UNCHANGED'
  scheme: NominationScheme
  name: string
  relationship: string
  before: StoredNominee | null
  proposed: StoredNominee | null
  changes: PublicDiffField[]
}

const isoDay = (d: Date | string | null | undefined) => {
  if (!d) return undefined
  const date = typeof d === 'string' ? new Date(d) : d
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10)
}
const toUtcDate = (iso: string | undefined) => (iso ? new Date(`${iso}T00:00:00.000Z`) : undefined)
const personKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
const encryptJson = (data: unknown) => encrypt(JSON.stringify(data))
const decryptJson = <T>(cipher: string) => JSON.parse(decrypt(cipher)) as T
const missing = () => new ORPCError('NOT_FOUND', { message: 'Profile change request not found' })
const hashOf = (payload: unknown) => fingerprint(stableJson(payload))

const FAMILY_REL_LABEL: Record<FamilyRelationship, string> = {
  SPOUSE: 'Spouse',
  SON: 'Son',
  DAUGHTER: 'Daughter',
  FATHER: 'Father',
  MOTHER: 'Mother',
  BROTHER: 'Brother',
  SISTER: 'Sister',
  FATHER_IN_LAW: 'Father-in-law',
  MOTHER_IN_LAW: 'Mother-in-law',
  OTHER: 'Other relative',
}

const NOMINEE_SCHEME_LABEL: Record<NominationScheme, string> = {
  GENERAL: 'Joining form',
  GRATUITY: 'Gratuity (Form F)',
  ESIC: 'ESIC (Form 1)',
}

const GENDER_LABEL: Record<Gender, string> = { MALE: 'Male', FEMALE: 'Female', TRANSGENDER: 'Transgender' }

const maskLast4 = (digits?: string) => (digits ? `•••• •••• ${digits}` : null)

function canonicalFamilyMember(row: LiveProfileState['familyMembers'][number]): StoredFamilyMember {
  const dob = isoDay(row.dateOfBirth)
  return {
    name: row.name,
    relationship: row.relationship,
    ...(row.gender ? { gender: row.gender } : {}),
    ...(dob ? { dateOfBirth: dob } : {}),
    ...(row.aadhaarEncrypted ? { aadhaarEncrypted: row.aadhaarEncrypted } : {}),
    ...(row.aadhaarLast4 ? { aadhaarLast4: row.aadhaarLast4 } : {}),
    ...(row.preExistingDisease ? { preExistingDisease: row.preExistingDisease } : {}),
    ...(row.livesWithEmployee !== null && row.livesWithEmployee !== undefined ? { livesWithEmployee: row.livesWithEmployee } : {}),
    ...(row.residenceTown ? { residenceTown: row.residenceTown } : {}),
    ...(row.residenceState ? { residenceState: row.residenceState } : {}),
  }
}

function canonicalNominee(row: LiveProfileState['nominees'][number]): StoredNominee {
  const dob = isoDay(row.dateOfBirth)
  return {
    scheme: row.scheme,
    name: row.name,
    relationship: row.relationship,
    ...(dob ? { dateOfBirth: dob } : {}),
    ...(row.address ? { address: row.address } : {}),
    ...(row.sharePercent !== null && row.sharePercent !== undefined ? { sharePercent: row.sharePercent } : {}),
    ...(row.guardianName ? { guardianName: row.guardianName } : {}),
    ...(row.guardianAddress ? { guardianAddress: row.guardianAddress } : {}),
  }
}

function canonicalGratuity(row: LiveProfileState['statutory'], joiningType: JoiningType, gender: Gender | null, maritalStatus: MaritalStatus | null): StoredGratuity | null {
  if (joiningType !== 'REGULAR') return null
  const marriedWoman = gender === 'FEMALE' && maritalStatus === 'MARRIED'
  const excluded = isoDay(row?.gratuityHusbandExcludedOn)
  return {
    ...(row?.gratuityParentsNotDependent !== null && row?.gratuityParentsNotDependent !== undefined
      ? { gratuityParentsNotDependent: row.gratuityParentsNotDependent }
      : {}),
    ...(marriedWoman && row?.gratuityHusbandsParentsNotDependent !== null && row?.gratuityHusbandsParentsNotDependent !== undefined
      ? { gratuityHusbandsParentsNotDependent: row.gratuityHusbandsParentsNotDependent }
      : {}),
    ...(marriedWoman && excluded ? { gratuityHusbandExcludedOn: excluded } : {}),
  }
}

function buildFamilyBefore(state: LiveProfileState): StoredFamilySnapshot {
  return {
    maritalStatus: state.maritalStatus,
    familyMembers: state.familyMembers.map(canonicalFamilyMember),
  }
}

function familyComparePayload(snap: StoredFamilySnapshot) {
  return {
    maritalStatus: snap.maritalStatus,
    familyMembers: snap.familyMembers.map(stableJson).sort(),
  }
}

function buildNomineesBefore(state: LiveProfileState): StoredNomineesSnapshot {
  return {
    joiningType: state.joiningType,
    gender: state.gender,
    maritalStatus: state.maritalStatus,
    esicApplicable: state.statutory?.esicApplicable === true,
    familyMembers: state.familyMembers.map((m) => ({ name: m.name, relationship: m.relationship })),
    nominees: state.nominees.map(canonicalNominee),
    gratuity: canonicalGratuity(state.statutory, state.joiningType, state.gender, state.maritalStatus),
  }
}

function nomineesComparePayload(snap: StoredNomineesSnapshot) {
  return {
    joiningType: snap.joiningType,
    gender: snap.gender,
    maritalStatus: snap.maritalStatus,
    esicApplicable: snap.esicApplicable,
    familyMembers: snap.familyMembers.map((m) => `${personKey(m.name)}:${m.relationship}`).sort(),
    nominees: snap.nominees.map(stableJson).sort(),
    gratuity: snap.gratuity ? stableJson(snap.gratuity) : null,
  }
}

function parseOrBadRequest<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }, value: unknown): T {
  const res = schema.safeParse(value)
  if (!res.success) {
    throw new ORPCError('BAD_REQUEST', { message: res.error.issues[0]?.message ?? 'Invalid profile details' })
  }
  return res.data
}

function assertFamilyRules(maritalStatus: MaritalStatus | null, members: StoredFamilyMember[]) {
  if (maritalStatus !== 'MARRIED' && maritalStatus !== 'SEPARATED' && maritalStatus !== 'WIDOWED') {
    if (members.some((m) => m.relationship === 'SPOUSE')) {
      throw new ORPCError('BAD_REQUEST', {
        message: 'A spouse can only be listed when marital status is Married, Separated or Widowed. Contact HR to update marital status first.',
      })
    }
  }
  for (const m of members) {
    parseOrBadRequest(familyMemberSchema, {
      name: m.name,
      relationship: m.relationship,
      gender: m.gender,
      dateOfBirth: toUtcDate(m.dateOfBirth),
      preExistingDisease: m.preExistingDisease,
      livesWithEmployee: m.livesWithEmployee,
      residenceTown: m.residenceTown,
      residenceState: m.residenceState,
    })
  }
}

function normalizeProposedFamily(
  maritalStatus: MaritalStatus | null,
  inputMembers: NonNullable<SubmitInput['familyMembers']>,
  savedMembers: readonly { name: string; aadhaarEncrypted?: string | null; aadhaarLast4?: string | null }[],
): StoredFamilySnapshot {
  const familyMembers: StoredFamilyMember[] = inputMembers.map(({ aadhaar, aadhaarLast4, ...rest }) => {
    const parsed = parseOrBadRequest(familyMemberSchema, { ...rest, aadhaar })
    const dob = isoDay(parsed.dateOfBirth)
    let encrypted: string | undefined
    let savedLast4: string | undefined
    if (parsed.aadhaar) {
      encrypted = encrypt(parsed.aadhaar)
      savedLast4 = last4(parsed.aadhaar)
    } else if (aadhaarLast4) {
      const kept = savedMembers.find((s) => s.aadhaarEncrypted && s.aadhaarLast4 === aadhaarLast4 && personKey(s.name) === personKey(parsed.name))
      if (!kept) {
        throw new ORPCError('BAD_REQUEST', { message: `Enter the Aadhaar number of ${parsed.name} again` })
      }
      encrypted = kept.aadhaarEncrypted!
      savedLast4 = kept.aadhaarLast4!
    }
    return {
      name: parsed.name,
      relationship: parsed.relationship,
      ...(parsed.gender ? { gender: parsed.gender } : {}),
      ...(dob ? { dateOfBirth: dob } : {}),
      ...(encrypted ? { aadhaarEncrypted: encrypted } : {}),
      ...(savedLast4 ? { aadhaarLast4: savedLast4 } : {}),
      ...(parsed.preExistingDisease ? { preExistingDisease: parsed.preExistingDisease } : {}),
      ...(parsed.livesWithEmployee !== undefined ? { livesWithEmployee: parsed.livesWithEmployee } : {}),
      ...(parsed.residenceTown ? { residenceTown: parsed.residenceTown } : {}),
      ...(parsed.residenceState ? { residenceState: parsed.residenceState } : {}),
    }
  })
  assertFamilyRules(maritalStatus, familyMembers)
  return { maritalStatus, familyMembers }
}

function computeGratuityNoFamily(
  maritalStatus: MaritalStatus | null,
  gender: Gender | null,
  familyMembers: { name: string; relationship: FamilyRelationship }[],
  gratuity: StoredGratuity | null,
): boolean | undefined {
  if (!gratuity || gratuity.gratuityParentsNotDependent === undefined) return undefined
  const marriedWoman = gender === 'FEMALE' && maritalStatus === 'MARRIED'
  if (marriedWoman && gratuity.gratuityHusbandsParentsNotDependent === undefined) return undefined
  const hasSpouse = maritalStatus === 'MARRIED' || maritalStatus === 'SEPARATED'
  const hasFamily =
    hasSpouse ||
    familyMembers.some((m) => ['SPOUSE', 'SON', 'DAUGHTER'].includes(m.relationship)) ||
    gratuity.gratuityParentsNotDependent === false ||
    (marriedWoman && gratuity.gratuityHusbandsParentsNotDependent === false)
  return !hasFamily
}

function gratuityAllowedFamily(
  maritalStatus: MaritalStatus | null,
  gender: Gender | null,
  familyMembers: { name: string; relationship: FamilyRelationship }[],
  gratuity: StoredGratuity | null,
) {
  const parentsDependent = gratuity?.gratuityParentsNotDependent !== true
  const marriedWoman = gender === 'FEMALE' && maritalStatus === 'MARRIED'
  const inLawsDependent = marriedWoman && gratuity?.gratuityHusbandsParentsNotDependent !== true
  const eligible = familyMembers.filter(
    (m) =>
      ['SPOUSE', 'SON', 'DAUGHTER', 'OTHER'].includes(m.relationship) ||
      (parentsDependent && ['FATHER', 'MOTHER'].includes(m.relationship)) ||
      (inLawsDependent && ['FATHER_IN_LAW', 'MOTHER_IN_LAW'].includes(m.relationship)),
  )
  return eligible
}

function assertNomineesRules(snap: StoredNomineesSnapshot) {
  const parsedNominees = parseOrBadRequest(
    nomineesSchema,
    snap.nominees.map((n) => ({
      ...n,
      dateOfBirth: toUtcDate(n.dateOfBirth),
    })),
  )
  if (snap.joiningType !== 'REGULAR' && parsedNominees.some((n) => n.scheme !== 'GENERAL')) {
    throw new ORPCError('BAD_REQUEST', { message: 'Only a joining-form nominee applies for this employment category' })
  }
  if (!snap.esicApplicable && parsedNominees.some((n) => n.scheme === 'ESIC')) {
    throw new ORPCError('BAD_REQUEST', { message: 'ESIC nominee is only needed when ESIC applies' })
  }
  if (snap.gratuity) {
    parseOrBadRequest(gratuityChangeSchema, {
      ...snap.gratuity,
      gratuityHusbandExcludedOn: toUtcDate(snap.gratuity.gratuityHusbandExcludedOn),
    })
  }
  const gratuityNominees = parsedNominees.filter((n) => n.scheme === 'GRATUITY')
  if (snap.joiningType === 'REGULAR' && gratuityNominees.length > 0 && computeGratuityNoFamily(snap.maritalStatus, snap.gender, snap.familyMembers, snap.gratuity) === false) {
    const allowedNames = new Set(gratuityAllowedFamily(snap.maritalStatus, snap.gender, snap.familyMembers, snap.gratuity).map((m) => personKey(m.name)))
    const outsiders = gratuityNominees.filter((n) => !allowedNames.has(personKey(n.name)))
    if (outsiders.length > 0) {
      throw new ORPCError('BAD_REQUEST', {
        message: `Under Payment of Gratuity rules, ${outsiders.map((o) => o.name).join(', ')} must match an eligible member in your family details (spouse, children, or dependent parents).`,
      })
    }
  }
}

function normalizeProposedNominees(state: LiveProfileState, input: SubmitInput): StoredNomineesSnapshot {
  const before = buildNomineesBefore(state)
  const nominees: StoredNominee[] = (input.nominees ?? []).map((n) => {
    const dob = isoDay(n.dateOfBirth)
    return {
      scheme: n.scheme,
      name: n.name,
      relationship: n.relationship,
      ...(dob ? { dateOfBirth: dob } : {}),
      ...(n.address ? { address: n.address } : {}),
      ...(n.sharePercent !== undefined ? { sharePercent: n.sharePercent } : {}),
      ...(n.guardianName ? { guardianName: n.guardianName } : {}),
      ...(n.guardianAddress ? { guardianAddress: n.guardianAddress } : {}),
    }
  })

  let gratuity: StoredGratuity | null = before.gratuity
  if (state.joiningType === 'REGULAR' && input.gratuity !== undefined) {
    const marriedWoman = state.gender === 'FEMALE' && state.maritalStatus === 'MARRIED'
    const excluded = isoDay(input.gratuity.gratuityHusbandExcludedOn)
    gratuity = {
      ...(input.gratuity.gratuityParentsNotDependent !== undefined
        ? { gratuityParentsNotDependent: input.gratuity.gratuityParentsNotDependent }
        : {}),
      ...(marriedWoman && input.gratuity.gratuityHusbandsParentsNotDependent !== undefined
        ? { gratuityHusbandsParentsNotDependent: input.gratuity.gratuityHusbandsParentsNotDependent }
        : {}),
      ...(marriedWoman && excluded ? { gratuityHusbandExcludedOn: excluded } : {}),
    }
  }

  const proposed: StoredNomineesSnapshot = {
    joiningType: state.joiningType,
    gender: state.gender,
    maritalStatus: state.maritalStatus,
    esicApplicable: state.statutory?.esicApplicable === true,
    familyMembers: before.familyMembers,
    nominees,
    gratuity,
  }
  assertNomineesRules(proposed)
  return proposed
}

function stripFamilySecret(m: StoredFamilyMember, seeAadhaar: boolean): PublicFamilyMember {
  const { aadhaarEncrypted: _enc, aadhaarLast4, ...rest } = m
  return seeAadhaar && aadhaarLast4 ? { ...rest, aadhaarLast4 } : rest
}

function diffFamily(before: StoredFamilySnapshot, proposed: StoredFamilySnapshot, seeAadhaar: boolean): FamilyDiffItem[] {
  const bList = before.familyMembers.map((m) => ({ raw: m, pub: stripFamilySecret(m, seeAadhaar) }))
  const pList = proposed.familyMembers.map((m) => ({ raw: m, pub: stripFamilySecret(m, seeAadhaar) }))
  const matchedBefore = new Set<number>()
  const items: FamilyDiffItem[] = []

  for (const p of pList) {
    let bi = bList.findIndex((b, idx) => !matchedBefore.has(idx) && personKey(b.raw.name) === personKey(p.raw.name) && b.raw.relationship === p.raw.relationship)
    if (bi === -1) bi = bList.findIndex((b, idx) => !matchedBefore.has(idx) && personKey(b.raw.name) === personKey(p.raw.name))
    if (bi === -1) {
      items.push({ kind: 'ADDED', name: p.pub.name, relationship: p.pub.relationship, before: null, proposed: p.pub, changes: [] })
      continue
    }
    matchedBefore.add(bi)
    const b = bList[bi]!
    const changes: PublicDiffField[] = []
    if (b.raw.relationship !== p.raw.relationship) changes.push({ field: 'relationship', label: 'Relationship', before: FAMILY_REL_LABEL[b.raw.relationship], after: FAMILY_REL_LABEL[p.raw.relationship] })
    if (b.raw.gender !== p.raw.gender) changes.push({ field: 'gender', label: 'Gender', before: b.raw.gender ? GENDER_LABEL[b.raw.gender] : null, after: p.raw.gender ? GENDER_LABEL[p.raw.gender] : null })
    if (b.raw.dateOfBirth !== p.raw.dateOfBirth) changes.push({ field: 'dateOfBirth', label: 'Date of birth', before: b.raw.dateOfBirth ?? null, after: p.raw.dateOfBirth ?? null })
    const aadhaarChanged = (b.raw.aadhaarEncrypted ?? '') !== (p.raw.aadhaarEncrypted ?? '') || (b.raw.aadhaarLast4 ?? '') !== (p.raw.aadhaarLast4 ?? '')
    if (aadhaarChanged) {
      changes.push({
        field: 'aadhaarLast4',
        label: 'Aadhaar',
        before: seeAadhaar ? maskLast4(b.raw.aadhaarLast4) : b.raw.aadhaarLast4 ? 'On file (restricted)' : null,
        after: seeAadhaar ? maskLast4(p.raw.aadhaarLast4) : p.raw.aadhaarLast4 ? 'Updated (restricted)' : null,
      })
    }
    if ((b.raw.preExistingDisease ?? null) !== (p.raw.preExistingDisease ?? null)) {
      changes.push({ field: 'preExistingDisease', label: 'Pre-existing disease', before: b.raw.preExistingDisease ?? null, after: p.raw.preExistingDisease ?? null })
    }
    if ((b.raw.livesWithEmployee ?? null) !== (p.raw.livesWithEmployee ?? null)) {
      const yn = (v?: boolean) => (v === true ? 'Yes' : v === false ? 'No' : null)
      changes.push({ field: 'livesWithEmployee', label: 'Lives with employee', before: yn(b.raw.livesWithEmployee), after: yn(p.raw.livesWithEmployee) })
    }
    const bPlace = [b.raw.residenceTown, b.raw.residenceState].filter(Boolean).join(', ') || null
    const pPlace = [p.raw.residenceTown, p.raw.residenceState].filter(Boolean).join(', ') || null
    if (bPlace !== pPlace) changes.push({ field: 'residence', label: 'Residence', before: bPlace, after: pPlace })

    items.push({
      kind: changes.length > 0 ? 'UPDATED' : 'UNCHANGED',
      name: p.pub.name,
      relationship: p.pub.relationship,
      before: b.pub,
      proposed: p.pub,
      changes,
    })
  }

  for (let i = 0; i < bList.length; i++) {
    if (matchedBefore.has(i)) continue
    const b = bList[i]!
    items.push({ kind: 'REMOVED', name: b.pub.name, relationship: b.pub.relationship, before: b.pub, proposed: null, changes: [] })
  }
  return items
}

function diffNominees(before: StoredNomineesSnapshot, proposed: StoredNomineesSnapshot) {
  const bList = before.nominees
  const pList = proposed.nominees
  const matchedBefore = new Set<number>()
  const nomineeItems: NomineeDiffItem[] = []

  for (const p of pList) {
    const bi = bList.findIndex((b, idx) => !matchedBefore.has(idx) && b.scheme === p.scheme && personKey(b.name) === personKey(p.name))
    if (bi === -1) {
      nomineeItems.push({ kind: 'ADDED', scheme: p.scheme, name: p.name, relationship: p.relationship, before: null, proposed: p, changes: [] })
      continue
    }
    matchedBefore.add(bi)
    const b = bList[bi]!
    const changes: PublicDiffField[] = []
    if (b.relationship !== p.relationship) changes.push({ field: 'relationship', label: 'Relationship', before: b.relationship, after: p.relationship })
    if ((b.dateOfBirth ?? null) !== (p.dateOfBirth ?? null)) changes.push({ field: 'dateOfBirth', label: 'Date of birth', before: b.dateOfBirth ?? null, after: p.dateOfBirth ?? null })
    if ((b.sharePercent ?? null) !== (p.sharePercent ?? null)) {
      changes.push({ field: 'sharePercent', label: 'Share %', before: b.sharePercent !== undefined ? `${b.sharePercent}%` : null, after: p.sharePercent !== undefined ? `${p.sharePercent}%` : null })
    }
    if ((b.address ?? null) !== (p.address ?? null)) changes.push({ field: 'address', label: 'Address', before: b.address ?? null, after: p.address ?? null })
    if ((b.guardianName ?? null) !== (p.guardianName ?? null)) changes.push({ field: 'guardianName', label: 'Guardian', before: b.guardianName ?? null, after: p.guardianName ?? null })
    if ((b.guardianAddress ?? null) !== (p.guardianAddress ?? null)) changes.push({ field: 'guardianAddress', label: 'Guardian address', before: b.guardianAddress ?? null, after: p.guardianAddress ?? null })

    nomineeItems.push({
      kind: changes.length > 0 ? 'UPDATED' : 'UNCHANGED',
      scheme: p.scheme,
      name: p.name,
      relationship: p.relationship,
      before: b,
      proposed: p,
      changes,
    })
  }

  for (let i = 0; i < bList.length; i++) {
    if (matchedBefore.has(i)) continue
    const b = bList[i]!
    nomineeItems.push({ kind: 'REMOVED', scheme: b.scheme, name: b.name, relationship: b.relationship, before: b, proposed: null, changes: [] })
  }

  const gratuityChanges: PublicDiffField[] = []
  const bg = before.gratuity
  const pg = proposed.gratuity
  if (bg || pg) {
    const depAnswer = (v?: boolean) => (v === true ? 'No (not dependent)' : v === false ? 'Yes (dependent)' : null)
    if (bg?.gratuityParentsNotDependent !== pg?.gratuityParentsNotDependent) {
      gratuityChanges.push({
        field: 'gratuityParentsNotDependent',
        label: 'Do parents depend on salary?',
        before: depAnswer(bg?.gratuityParentsNotDependent),
        after: depAnswer(pg?.gratuityParentsNotDependent),
      })
    }
    if (bg?.gratuityHusbandsParentsNotDependent !== pg?.gratuityHusbandsParentsNotDependent) {
      gratuityChanges.push({
        field: 'gratuityHusbandsParentsNotDependent',
        label: "Do husband's parents depend on salary?",
        before: depAnswer(bg?.gratuityHusbandsParentsNotDependent),
        after: depAnswer(pg?.gratuityHusbandsParentsNotDependent),
      })
    }
    if ((bg?.gratuityHusbandExcludedOn ?? null) !== (pg?.gratuityHusbandExcludedOn ?? null)) {
      gratuityChanges.push({
        field: 'gratuityHusbandExcludedOn',
        label: 'Notice excluding husband date',
        before: bg?.gratuityHusbandExcludedOn ?? null,
        after: pg?.gratuityHusbandExcludedOn ?? null,
      })
    }
  }

  return { nomineeItems, gratuityChanges }
}

async function decorate(rows: ProfileChangeRequestRow[], viewer: CurrentUser) {
  const states = await approvalsService.statusOf(rows.map((r) => r.approvalRequestId))
  return rows.map((r) => {
    const own = r.employeeId === viewer.employeeId
    const hasPersonal = own || (!inSelfService(viewer) && hasLevelAt(viewer, 'EMPLOYEES', r.employee, 'READ') && hasLevelAt(viewer, 'EMPLOYEE_PERSONAL_DETAILS', r.employee, 'READ'))
    const approval = states.get(r.approvalRequestId) ?? null
    const base = {
      id: r.id,
      section: r.section,
      reason: r.reason,
      createdAt: r.createdAt,
      closedAt: r.closedAt,
      appliedAt: r.appliedAt,
      approvalRequestId: r.approvalRequestId,
      approvalStatus: r.approvalRequest.status,
      cancelReason: r.approvalRequest.cancelReason,
      approval,
      canWithdraw: own && inSelfService(viewer) && r.closedAt === null && (r.approvalRequest.status === 'PENDING' || r.approvalRequest.status === 'SENT_BACK'),
      canCorrect: own && inSelfService(viewer) && r.closedAt === null && r.approvalRequest.status === 'SENT_BACK',
      employee: {
        employeeCode: r.employee.employeeCode,
        name: fullName(r.employee),
        company: r.employee.company,
      },
      diffLocked: !hasPersonal,
    }
    if (!hasPersonal) {
      return {
        ...base,
        familyDiff: null,
        nomineeDiff: null,
        draftProposed: null,
      }
    }
    const showDraft = own && inSelfService(viewer) && r.closedAt === null && approval?.status === 'SENT_BACK'
    if (r.section === 'FAMILY') {
      const before = decryptJson<StoredFamilySnapshot>(r.beforeSnapshotEncrypted)
      const proposed = decryptJson<StoredFamilySnapshot>(r.proposedSnapshotEncrypted)
      return {
        ...base,
        familyDiff: {
          items: diffFamily(before, proposed, true),
          beforeCount: before.familyMembers.length,
          proposedCount: proposed.familyMembers.length,
        },
        nomineeDiff: null,
        draftProposed: showDraft
          ? {
              familyMembers: proposed.familyMembers.map(({ aadhaarEncrypted: _a, dateOfBirth, ...m }) => ({
                ...m,
                ...(dateOfBirth ? { dateOfBirth: toUtcDate(dateOfBirth) } : {}),
              })),
              nominees: [] as StoredNominee[],
              gratuity: undefined,
            }
          : null,
      }
    }
    const before = decryptJson<StoredNomineesSnapshot>(r.beforeSnapshotEncrypted)
    const proposed = decryptJson<StoredNomineesSnapshot>(r.proposedSnapshotEncrypted)
    return {
      ...base,
      familyDiff: null,
      nomineeDiff: {
        ...diffNominees(before, proposed),
        beforeCount: before.nominees.length,
        proposedCount: proposed.nominees.length,
      },
      draftProposed: showDraft
        ? {
            familyMembers: [] as Omit<StoredFamilyMember, 'aadhaarEncrypted'>[],
            nominees: proposed.nominees.map(({ dateOfBirth, ...n }) => ({
              ...n,
              ...(dateOfBirth ? { dateOfBirth: toUtcDate(dateOfBirth) } : {}),
            })),
            gratuity: proposed.gratuity
              ? {
                  ...proposed.gratuity,
                  ...(proposed.gratuity.gratuityHusbandExcludedOn
                    ? { gratuityHusbandExcludedOn: toUtcDate(proposed.gratuity.gratuityHusbandExcludedOn) }
                    : {}),
                }
              : undefined,
          }
        : null,
    }
  })
}

async function canReadRequest(viewer: CurrentUser, row: ProfileChangeRequestRow) {
  if (row.employeeId === viewer.employeeId) return true
  if (!inSelfService(viewer) && hasLevelAt(viewer, 'EMPLOYEES', row.employee, 'READ') && hasLevelAt(viewer, 'EMPLOYEE_PERSONAL_DETAILS', row.employee, 'READ')) {
    return true
  }
  return approvalsService.canSeeRequest(viewer, row.approvalRequestId)
}

const stripNulls = <T extends Record<string, unknown>>(row: T) =>
  Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== undefined)) as { [K in keyof T]?: NonNullable<T[K]> }

export async function mine(viewer: CurrentUser) {
  assertSelfService(viewer)
  const [live, rows] = await Promise.all([repository.findLiveState(viewer.employeeId), repository.listOwn(viewer.employeeId)])
  if (!live) throw missing()
  const items = await decorate(rows, viewer)
  const gratuity = canonicalGratuity(live.statutory, live.joiningType, live.gender, live.maritalStatus)
  return {
    canSubmit: live.status !== 'EXITED',
    joiningType: live.joiningType,
    draftForm: {
      personal: stripNulls({ gender: live.gender, maritalStatus: live.maritalStatus }),
      addresses: live.addresses.map(stripNulls),
      statutory: { esicApplicable: live.statutory?.esicApplicable ?? false },
      familyMembers: live.familyMembers.map(({ aadhaarEncrypted: _a, ...member }) => stripNulls(member)),
      nominees: live.nominees.map(stripNulls),
      gratuity: gratuity
        ? {
            ...gratuity,
            ...(gratuity.gratuityHusbandExcludedOn ? { gratuityHusbandExcludedOn: toUtcDate(gratuity.gratuityHusbandExcludedOn) } : {}),
          }
        : undefined,
    },
    items,
  }
}

export async function getBy(viewer: CurrentUser, input: { id: number } | { approvalRequestId: number }) {
  const row = 'id' in input ? await repository.findById(input.id) : await repository.findByApproval(input.approvalRequestId)
  if (!row || !(await canReadRequest(viewer, row))) throw missing()
  return (await decorate([row], viewer))[0]!
}

export async function list(viewer: CurrentUser, input: z.infer<typeof listProfileRequestsInput>) {
  const result = await repository.listScoped(scopeOf(viewer, 'EMPLOYEES'), scopeOf(viewer, 'EMPLOYEE_PERSONAL_DETAILS'), input)
  return {
    items: await decorate(result.items, viewer),
    total: result.total,
    page: input.page,
    pageSize: input.pageSize,
  }
}

function prepareProfileProposal(state: LiveProfileState, input: SubmitInput, priorProposedEncrypted?: string) {
  let beforeEncrypted: string
  let beforeHash: string
  let proposedEncrypted: string
  let summary: string
  const cleanReason = input.reason.trim().replace(/\s+/g, ' ')
  const shortReason = cleanReason.length > 140 ? `${cleanReason.slice(0, 137)}…` : cleanReason

  if (input.section === 'FAMILY') {
    const before = buildFamilyBefore(state)
    const priorMembers = priorProposedEncrypted ? decryptJson<StoredFamilySnapshot>(priorProposedEncrypted).familyMembers : []
    const proposed = normalizeProposedFamily(state.maritalStatus, input.familyMembers ?? [], [...state.familyMembers, ...priorMembers])
    beforeHash = hashOf(familyComparePayload(before))
    const proposedHash = hashOf(familyComparePayload(proposed))
    if (beforeHash === proposedHash) {
      throw new ORPCError('BAD_REQUEST', { message: 'No changes detected from your saved family details' })
    }
    beforeEncrypted = encryptJson(before)
    proposedEncrypted = encryptJson(proposed)
    summary = `Family details update (${before.familyMembers.length} -> ${proposed.familyMembers.length} members) · ${shortReason}`
  } else {
    const before = buildNomineesBefore(state)
    const proposed = normalizeProposedNominees(state, input)
    beforeHash = hashOf(nomineesComparePayload(before))
    const proposedHash = hashOf(nomineesComparePayload(proposed))
    if (beforeHash === proposedHash) {
      throw new ORPCError('BAD_REQUEST', { message: 'No changes detected from your saved nominees or Form F answers' })
    }
    beforeEncrypted = encryptJson(before)
    proposedEncrypted = encryptJson(proposed)
    const schemes = [...new Set(proposed.nominees.map((n) => NOMINEE_SCHEME_LABEL[n.scheme]))].join(', ') || 'None'
    summary = `Nominees & Form F update (${schemes}) · ${shortReason}`
  }
  return { cleanReason, beforeEncrypted, beforeHash, proposedEncrypted, summary }
}

export async function submit(viewer: CurrentUser, input: SubmitInput) {
  ensureFeatureRegistered()
  assertSelfService(viewer)
  let created: { id: number; approvalRequestId: number; outcome: Awaited<ReturnType<typeof approvalsService.raiseRequest>>['outcome'] }
  try {
    created = await prisma.$transaction(async (tx) => {
      const state = await repository.findLiveState(viewer.employeeId, tx)
      if (!state) throw missing()
      if (state.status === 'EXITED') {
        throw new ORPCError('CONFLICT', { message: 'Exited employees cannot submit profile change requests' })
      }
      const existing = await repository.findOpenForSection(viewer.employeeId, input.section, tx)
      if (existing) {
        throw new ORPCError('CONFLICT', {
          message: `You already have a pending ${input.section === 'FAMILY' ? 'family' : 'nominees'} change request. Withdraw it or wait for a decision first.`,
        })
      }

      const { cleanReason, beforeEncrypted, beforeHash, proposedEncrypted, summary } = prepareProfileProposal(state, input)

      const approval = await approvalsService.raiseRequest(
        {
          employeeId: state.id,
          requestedById: viewer.employeeId,
          feature: 'FAMILY_NOMINEE_CHANGE',
          kinds: ['FAMILY_NOMINEE_CHANGE'],
          summary,
        },
        tx,
      )
      const record = await repository.createRequest(
        {
          employeeId: state.id,
          section: input.section,
          reason: cleanReason,
          beforeSnapshotEncrypted: beforeEncrypted,
          beforeHash,
          proposedSnapshotEncrypted: proposedEncrypted,
          approvalRequestId: approval.id,
        },
        viewer.employeeId,
        tx,
      )
      return { id: record.id, approvalRequestId: approval.id, outcome: approval.outcome }
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ORPCError('CONFLICT', {
        message: 'You already have a pending change request for this section. Withdraw it or wait for a decision first.',
      })
    }
    throw error
  }
  await approvalsService.finishAndNotify(created.approvalRequestId, created.outcome)
  return getBy(viewer, { id: created.id })
}

export async function withdraw(viewer: CurrentUser, id: number) {
  ensureFeatureRegistered()
  assertSelfService(viewer)
  const row = await repository.findById(id)
  if (!row || row.employeeId !== viewer.employeeId) throw missing()
  if (row.closedAt !== null || (row.approvalRequest.status !== 'PENDING' && row.approvalRequest.status !== 'SENT_BACK')) {
    throw new ORPCError('CONFLICT', { message: 'Only a pending change request can be withdrawn' })
  }
  await approvalsService.cancel(viewer, { id: row.approvalRequestId, reason: 'Withdrawn by employee' })
  return getBy(viewer, { id: row.id })
}

async function onClosed(approvalRequestId: number, outcome: 'APPROVED' | 'CLOSED', actorId: ActorId, tx: DbClient) {
  const row = await repository.findByApproval(approvalRequestId, tx)
  if (!row || row.closedAt !== null) {
    throw new ORPCError('CONFLICT', { message: 'This profile change request is already closed' })
  }
  const now = new Date()
  if (outcome !== 'APPROVED') {
    await repository.updateRequest(row.id, { closedAt: now }, actorId, tx)
    return
  }

  const live = await repository.findLiveState(row.employeeId, tx)
  if (!live) throw new ORPCError('CONFLICT', { message: 'Employee record no longer exists' })
  if (live.status === 'EXITED') {
    throw new ORPCError('CONFLICT', { message: 'Cannot apply family or nominee changes after the employee has exited' })
  }

  if (row.section === ('FAMILY' satisfies ProfileChangeSection)) {
    const liveBefore = buildFamilyBefore(live)
    const liveHash = hashOf(familyComparePayload(liveBefore))
    if (liveHash !== row.beforeHash) {
      throw new ORPCError('CONFLICT', {
        message: 'Family details or marital status changed after this request was submitted. Reject or withdraw this request so current records are not overwritten.',
      })
    }
    const proposed = decryptJson<StoredFamilySnapshot>(row.proposedSnapshotEncrypted)
    assertFamilyRules(live.maritalStatus, proposed.familyMembers)
    const rowsToSave = proposed.familyMembers.map((m) => ({
      name: m.name,
      relationship: m.relationship,
      ...(m.gender ? { gender: m.gender } : {}),
      ...(m.dateOfBirth ? { dateOfBirth: toUtcDate(m.dateOfBirth) } : {}),
      ...(m.aadhaarEncrypted ? { aadhaarEncrypted: m.aadhaarEncrypted, aadhaarLast4: m.aadhaarLast4 } : {}),
      ...(m.preExistingDisease ? { preExistingDisease: m.preExistingDisease } : {}),
      ...(m.livesWithEmployee !== undefined ? { livesWithEmployee: m.livesWithEmployee } : {}),
      ...(m.residenceTown ? { residenceTown: m.residenceTown } : {}),
      ...(m.residenceState ? { residenceState: m.residenceState } : {}),
    }))
    await formRepository.replaceFamilyMembers(row.employeeId, rowsToSave, actorId, tx)
  } else {
    const liveBefore = buildNomineesBefore(live)
    const liveHash = hashOf(nomineesComparePayload(liveBefore))
    if (liveHash !== row.beforeHash) {
      throw new ORPCError('CONFLICT', {
        message: 'Nominees, Gratuity declarations, or family members changed after this request was submitted. Reject or withdraw this request so current records are not overwritten.',
      })
    }
    const proposed = decryptJson<StoredNomineesSnapshot>(row.proposedSnapshotEncrypted)
    assertNomineesRules({
      ...proposed,
      joiningType: live.joiningType,
      gender: live.gender,
      maritalStatus: live.maritalStatus,
      esicApplicable: live.statutory?.esicApplicable === true,
      familyMembers: liveBefore.familyMembers,
    })
    const nomineeRows = proposed.nominees.map((n) => ({
      scheme: n.scheme,
      name: n.name,
      relationship: n.relationship,
      ...(n.dateOfBirth ? { dateOfBirth: toUtcDate(n.dateOfBirth) } : {}),
      ...(n.address ? { address: n.address } : {}),
      ...(n.sharePercent !== undefined ? { sharePercent: n.sharePercent } : {}),
      ...(n.guardianName ? { guardianName: n.guardianName } : {}),
      ...(n.guardianAddress ? { guardianAddress: n.guardianAddress } : {}),
    }))
    await formRepository.replaceNominees(row.employeeId, nomineeRows, actorId, tx)

    if (live.joiningType === 'REGULAR' && proposed.gratuity) {
      const marriedWoman = live.gender === 'FEMALE' && live.maritalStatus === 'MARRIED'
      const noFamily = computeGratuityNoFamily(live.maritalStatus, live.gender, liveBefore.familyMembers, proposed.gratuity)
      await formRepository.upsertStatutory(
        row.employeeId,
        {
          ...(noFamily !== undefined ? { gratuityNoFamily: noFamily } : {}),
          gratuityParentsNotDependent: proposed.gratuity.gratuityParentsNotDependent ?? null,
          gratuityHusbandsParentsNotDependent: marriedWoman ? (proposed.gratuity.gratuityHusbandsParentsNotDependent ?? null) : null,
          gratuityHusbandExcludedOn: marriedWoman ? (toUtcDate(proposed.gratuity.gratuityHusbandExcludedOn) ?? null) : null,
        },
        actorId,
        tx,
      )
    }
  }

  await repository.updateRequest(row.id, { closedAt: now, appliedAt: now }, actorId, tx)
}

let featureRegistered = false
export function ensureFeatureRegistered() {
  if (featureRegistered) return
  featureRegistered = true
  approvalsService.registerFeature('FAMILY_NOMINEE_CHANGE', {
    label: 'Family & nominee change',
    onApproved: (id, actor, tx) => onClosed(id, 'APPROVED', actor, tx),
    onRejected: (id, actor, tx) => onClosed(id, 'CLOSED', actor, tx),
    onCancelled: (id, actor, tx) => onClosed(id, 'CLOSED', actor, tx),
    canView: (viewer, placement) => hasLevelAt(viewer, 'EMPLOYEES', placement, 'READ') && hasLevelAt(viewer, 'EMPLOYEE_PERSONAL_DETAILS', placement, 'READ'),
    canCancel: (viewer, placement) => hasLevelAt(viewer, 'EMPLOYEES', placement, 'READ') && hasLevelAt(viewer, 'EMPLOYEE_PERSONAL_DETAILS', placement, 'WRITE'),
    link: (employeeCode) => `/manage/employees/${employeeCode}?tab=family`,
    revision: {
      snapshot: async (approvalRequestId, tx) => {
        const row = (await repository.findByApproval(approvalRequestId, tx))!
        if (row.section === ('FAMILY' satisfies ProfileChangeSection)) {
          const proposed = decryptJson<StoredFamilySnapshot>(row.proposedSnapshotEncrypted)
          return {
            section: row.section,
            reason: row.reason,
            beforeHash: row.beforeHash,
            // never store raw/encrypted Aadhaar in approval submission history
            proposed: { maritalStatus: proposed.maritalStatus, familyMembers: proposed.familyMembers.map(({ aadhaarEncrypted: _a, ...rest }) => rest) },
          }
        }
        return {
          section: row.section,
          reason: row.reason,
          beforeHash: row.beforeHash,
          proposed: decryptJson<StoredNomineesSnapshot>(row.proposedSnapshotEncrypted),
        }
      },
      correct: async (approvalRequestId, viewer, input, tx) => {
        const row = await repository.findByApproval(approvalRequestId, tx)
        if (!row || row.employeeId !== viewer.employeeId) throw new ORPCError('FORBIDDEN')
        if (row.closedAt !== null) throw new ORPCError('CONFLICT', { message: 'This profile change request is already closed' })
        const parsed = submitProfileChangeInput.parse(input)
        if (parsed.section !== row.section) throw new ORPCError('BAD_REQUEST', { message: 'Withdraw this request to change a different profile section' })
        const state = await repository.findLiveState(viewer.employeeId, tx)
        if (!state) throw missing()
        if (state.status === 'EXITED') throw new ORPCError('CONFLICT', { message: 'Exited employees cannot submit profile change requests' })
        const { cleanReason, beforeEncrypted, beforeHash, proposedEncrypted, summary } = prepareProfileProposal(state, parsed, row.proposedSnapshotEncrypted)
        await repository.updateRequest(
          row.id,
          { reason: cleanReason, beforeSnapshotEncrypted: beforeEncrypted, beforeHash, proposedSnapshotEncrypted: proposedEncrypted },
          viewer.employeeId,
          tx,
        )
        return summary
      },
    },
  })
}
