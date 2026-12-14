// Detects a file's real type from its first bytes ("magic numbers"). The type a browser sends is chosen by the
// client and can lie; this cannot (a renamed .exe is not a PDF).

export type DetectedFileType = 'application/pdf' | 'image/jpeg' | 'image/png'

const SIGNATURES: { type: DetectedFileType; bytes: number[] }[] = [
  { type: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { type: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { type: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
]

export function detectFileType(data: Uint8Array): DetectedFileType | null {
  const match = SIGNATURES.find(({ bytes }) => bytes.every((byte, i) => data[i] === byte))
  return match?.type ?? null
}

// Why a document file of this type cannot be kept, or null. Every document is a PDF, JPG or PNG; a photo is an image
// only - a PDF is not a photo (the user, 2026-12-14). ONE copy: candidates' and employees' documents both use it.
export function documentFileRefusal(documentType: string, fileType: DetectedFileType | null): string | null {
  if (!fileType) return 'Only PDF, JPG or PNG files can be uploaded'
  if (documentType === 'PHOTO' && fileType === 'application/pdf') return 'A photo must be a JPG or PNG image, not a PDF'
  return null
}

// Keeps only a plain file name for display / download (no folders, no control characters); `fallback` when nothing
// is left
export function cleanFileName(name: string, fallback = 'document'): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  return base.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 255) || fallback
}
