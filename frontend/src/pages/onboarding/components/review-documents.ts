import { client } from '@/lib/orpc'
import { errorMessage } from '@/lib/utils'
import type { CandidateDocument } from './labels'

// The hiring review's documents (the user, 2026-12-18): attached on the candidate's Offer tab, or chosen in the new-candidate
// form and uploaded once the candidate is created. The review's HR Head approves each before the CEO step.

export type ReviewDocumentType = CandidateDocument['type']
// the same list as REVIEW_DOCUMENT_TYPES on the server (documents.service.ts) - change both together
export const REVIEW_DOCUMENT_TYPES: ReviewDocumentType[] = ['PREVIOUS_PAYSLIP', 'CLASS_X_MARKSHEET', 'CLASS_XII_MARKSHEET', 'GRADUATION_CERTIFICATE', 'POST_GRADUATION_CERTIFICATE', 'EDUCATION_CERTIFICATE', 'OTHER_DOCUMENT']
const EDUCATION: ReviewDocumentType[] = ['CLASS_X_MARKSHEET', 'CLASS_XII_MARKSHEET', 'GRADUATION_CERTIFICATE', 'POST_GRADUATION_CERTIFICATE', 'EDUCATION_CERTIFICATE']
const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png']

// One choice of the picker: a document type, its label and the files of it
export type ReviewDocumentChoice = { type: ReviewDocumentType; label: string; files: File[] }

// an education document names its qualification, an "Other document" says what it is
export const needsLabel = (type: ReviewDocumentType) => type === 'OTHER_DOCUMENT' || EDUCATION.includes(type)
export const labelTitle = (type: ReviewDocumentType) => (type === 'OTHER_DOCUMENT' ? 'What is this document?' : EDUCATION.includes(type) ? 'Qualification' : 'Months covered (optional)')
export const labelPlaceholder = (type: ReviewDocumentType) => (type === 'OTHER_DOCUMENT' ? 'e.g. Previous offer letter' : EDUCATION.includes(type) ? 'e.g. B.Tech Mechanical' : 'e.g. Sep–Nov 2026')

// Checked before uploading (the API refuses over 6 MB without reading it); the API checks the real type again
export function fileProblem(files: File[]) {
  const bad = files.find((f) => !ALLOWED.includes(f.type) || f.size > MAX_BYTES)
  return bad ? `${bad.name}: only PDF, JPG or PNG files of 5 MB or less` : null
}

// Uploads the choices one file after another; returns the files that could not go up, each with why
export async function uploadReviewDocuments(candidateId: number, choices: ReviewDocumentChoice[]) {
  const failed: string[] = []
  for (const { type, label, files } of choices) {
    for (const file of files) {
      try {
        await client.candidates.documents.upload({ candidateId, type, file, ...(label.trim() && { label: label.trim() }) })
      } catch (error) {
        failed.push(`${file.name}: ${errorMessage(error)}`)
      }
    }
  }
  return failed
}
