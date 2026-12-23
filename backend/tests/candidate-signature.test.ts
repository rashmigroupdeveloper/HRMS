import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { env } from '#core/config/env'
import { createdBy, prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import * as mailer from '#core/mail/mailer'
import { renderLetterPdf } from '#core/pdf/letter-pdf'
import { readStoredFile, saveFile } from '#core/storage/file-storage'
import { candidatesService, offerLettersService } from '#modules/candidates'
import { designationsService } from '#modules/organization'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApprovedCandidate } from './helpers/candidates.js'
import { createCompany, createPlant } from './helpers/organization.js'
import { signaturePng } from './helpers/signature.js'
import { userWith } from './helpers/users.js'

// The candidate's signature on an online acceptance (the user, 2026-12-23): placed in the letter's box on a copy, which HR
// and the candidate then open; the letter as sent stays as it was.
describe("the candidate's signature", () => {
  const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
  const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
  const proof = { ip: null, userAgent: null }
  const code = '246810'
  let place: { companyId: number; plantId: number; designationId: number }
  let templateId: number

  const letterPdf = (box: boolean, before = 0) =>
    renderLetterPdf({
      doc: {
        type: 'doc',
        content: [
          ...Array.from({ length: before }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'A line of the letter' }] })),
          { type: 'letterBlock', attrs: { name: 'signature' } },
        ],
      },
      title: 'Test letter',
      blocks: { signature: { kind: 'note', text: '[stamp]', ...(box && { signatureBox: { caption: "Candidate's signature", name: 'Sign Test' } }) } },
    })

  async function sentLetter(pdf: Uint8Array) {
    const candidate = await createApprovedCandidate(
      {
        firstName: 'Sign', lastName: 'Test', mobile: '9876543210', personalEmail: 'sign.test@example.com', ...place,
        joiningType: 'OVERSEAS', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR', annualCtc: 1_200_000,
        proposedJoiningDate: new Date(Date.UTC(2099, 0, 15)), offerValidUntil: new Date(Date.UTC(2099, 0, 10)),
      },
      admin,
    )
    await candidatesService.recordOfferSent(candidate.id, `TEST/OFFER/${candidate.id}`, SYSTEM_ACTOR)
    const token = randomBytes(32).toString('base64url')
    const { id } = await prisma.offerLetter.create({
      data: {
        candidateId: candidate.id, revision: 0, letterTemplateId: templateId, sha256: sha256(pdf), sentAt: new Date(), sentById: SYSTEM_ACTOR, linkTokenHash: sha256(token),
        storageKey: await saveFile({ area: 'offer-letters', owner: ['TEST', String(candidate.id)], what: 'rev-0' }, 'application/pdf', pdf),
        otpValidUntil: new Date(Date.now() + 600_000), ...createdBy(SYSTEM_ACTOR),
      },
      select: { id: true },
    })
    await prisma.offerLetter.update({ where: { id }, data: { otpHash: sha256(`${id}:${code}`) } })
    return { token, id, candidateId: candidate.id }
  }
  const bytesOf = async (file: Blob) => new Uint8Array(await file.arrayBuffer())
  // where the last picture of a page is drawn: [width, height, x, y]
  function pictureOn(pdf: PDFDocument, page: number) {
    const contents = pdf.getPage(page).node.normalizedEntries().Contents!
    const text = contents.asArray().map((ref) => {
      const stream = pdf.context.lookup(ref) as PDFRawStream
      const bytes = stream.getContents()
      return (stream.dict.get(PDFName.of('Filter')) ? inflateSync(bytes) : Buffer.from(bytes)).toString('latin1')
    }).join('\n')
    const moves = [...text.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) cm\s+1 0 0 1 0 0 cm\s+([\d.]+) 0 0 ([\d.]+) 0 0 cm/g)].at(-1)
    return moves && { x: Number(moves[1]), y: Number(moves[2]), width: Number(moves[3]), height: Number(moves[4]) }
  }

  beforeAll(async () => {
    const companyId = (await createCompany()).id
    place = {
      companyId,
      plantId: (await createPlant(companyId)).id,
      designationId: (await designationsService.createDesignation({ name: `Signature test ${companyId}-${Date.now()}` }, SYSTEM_ACTOR)).id,
    }
    templateId = (await prisma.letterTemplate.create({ data: { kind: 'OFFER_LETTER', name: `Signature template ${Date.now()}`, body: '{}', ...createdBy(SYSTEM_ACTOR) }, select: { id: true } })).id
  })
  afterAll(() => prisma.$disconnect())

  it('is placed in the box on a copy HR and the candidate open; the letter as sent does not change', async () => {
    const pdf = await letterPdf(true, 60) // the box is on a later page
    const { token, id, candidateId } = await sentLetter(pdf)
    const mails = vi.spyOn(mailer, 'sendMail')
    try {
      const view = await offerLettersService.acceptOnline({ token, code, name: 'Sign Test', signature: signaturePng() }, proof)
      expect(view).toMatchObject({ state: 'ACCEPTED', signed: true })
      const forHr = await bytesOf(await offerLettersService.downloadOfferLetter(id, admin))
      const [listed] = await offerLettersService.listOfferLetters(candidateId, admin)
      expect(listed).toMatchObject({ signed: true, sha256: sha256(pdf), signedSha256: sha256(forHr) })
      expect(sha256(await bytesOf(await offerLettersService.downloadOfferLetter(id, admin, true)))).toBe(sha256(pdf))
      expect(sha256(await bytesOf(await offerLettersService.downloadByToken(token)))).toBe(sha256(forHr))

      const signed = await PDFDocument.load(forHr)
      expect(signed.getPageCount()).toBe((await PDFDocument.load(pdf)).getPageCount())
      // in the right half, inside the box (190 wide from the right margin), in proportion (120 x 40)
      const picture = pictureOn(signed, signed.getPageCount() - 1)!
      expect(picture.x).toBeGreaterThan(355)
      expect(picture.x + picture.width).toBeLessThan(546)
      expect(picture.width / picture.height).toBeCloseTo(3, 1)
      expect(picture.height).toBeLessThanOrEqual(52)

      // the candidate's record has the signed copy and both fingerprints
      await vi.waitFor(() => expect(mails.mock.calls.some(([m]) => m.kind === 'CANDIDATE_ACCEPTANCE')).toBe(true))
      const mail = mails.mock.calls.map(([m]) => m).find((m) => m.kind === 'CANDIDATE_ACCEPTANCE')!
      expect(sha256(mail.attachments![0]!.content as Buffer)).toBe(sha256(forHr))
      expect(mail.text).toContain(sha256(forHr))
      expect(mail.text).toContain(sha256(pdf))
    } finally {
      mails.mockRestore()
    }
  })

  it('goes on a page of its own when the letter was sent before the box existed', async () => {
    const pdf = await letterPdf(false)
    const { token, id } = await sentLetter(pdf)
    await offerLettersService.acceptOnline({ token, code, name: 'Sign Test', signature: signaturePng() }, proof)
    const signed = await PDFDocument.load(await bytesOf(await offerLettersService.downloadOfferLetter(id, admin)))
    expect(signed.getPageCount()).toBe(2)
    expect(pictureOn(signed, 1)).toBeDefined()
  })

  it('refuses a picture that is not a small PNG, without using a try of the code', async () => {
    const { token, id } = await sentLetter(await letterPdf(true))
    const accept = (signature: File) => offerLettersService.acceptOnline({ token, code, name: 'Sign Test', signature }, proof)
    const broken = new File([new Uint8Array(await signaturePng().arrayBuffer()).slice(0, 60)], 'signature.png')
    for (const bad of [new File(['not a picture'], 'signature.png'), broken, signaturePng(1300, 40)]) {
      await expect(accept(bad)).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('could not be read') })
    }
    expect(await prisma.offerLetter.findUniqueOrThrow({ where: { id }, select: { otpFailedAttempts: true, response: true, signedStorageKey: true } })).toEqual({ otpFailedAttempts: 0, response: null, signedStorageKey: null })
  })

  it('leaves no files behind when the acceptance fails at the last moment', async () => {
    const { token, id } = await sentLetter(await letterPdf(true))
    const failing = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('Changed at the same moment'))
    try {
      await expect(offerLettersService.acceptOnline({ token, code, name: 'Sign Test', signature: signaturePng() }, proof)).rejects.toThrow('Changed at the same moment')
    } finally {
      failing.mockRestore()
    }
    const { storageKey } = await prisma.offerLetter.findUniqueOrThrow({ where: { id }, select: { storageKey: true } })
    expect((await readStoredFile(storageKey)).length).toBeGreaterThan(0)
    const folder = resolve(env.STORAGE_DIR, storageKey, '..')
    expect(existsSync(folder)).toBe(true)
    expect(existsSync(`${folder}-signed`)).toBe(false)
    expect(existsSync(`${folder}-signature`)).toBe(false)
  })
})
