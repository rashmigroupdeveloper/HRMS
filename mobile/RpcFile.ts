// Expo 58 FetchResponse.formData reads URL-encoded fields only. The oRPC file
// endpoints return one multipart metadata field followed by one binary field.
// Read only the envelope into JS and keep the file itself in native blob storage.
function bytes(blob: Blob) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(new Error('Cannot read file response.'))
    reader.readAsArrayBuffer(blob)
  })
}
export async function fileFields(response: Response) {
  const type = response.headers.get('content-type') ?? ''
  const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type)
  const invalid = () => new Error('Invalid HRMS file response. Refresh and open the file again.')
  if (!boundary) throw invalid()
  const separator = '--' + (boundary[1] || boundary[2])
  const body = await response.blob()
  const header = String.fromCharCode(...(await bytes(body.slice(0, Math.min(body.size, 8192)))))
  const dataStart = header.indexOf('\r\n\r\n'),
    next = header.indexOf('\r\n' + separator + '\r\n', dataStart + 4)
  const fileStart = header.indexOf('\r\n\r\n', next + 2)
  if (
    !header.startsWith(separator + '\r\n') ||
    dataStart < 0 ||
    next < 0 ||
    fileStart < 0 ||
    !header.slice(0, dataStart).includes('name="data"')
  )
    throw invalid()
  const metadata = header.slice(dataStart + 4, next)
  const fileHeaders = header.slice(next, fileStart)
  const mime = /content-type:\s*([^\r\n]+)/i.exec(fileHeaders)?.[1]?.trim().toLowerCase()
  if (!fileHeaders.includes('name="0"') || !mime || !['application/pdf', 'image/png', 'image/jpeg'].includes(mime))
    throw invalid()
  const end = '\r\n' + separator + '--'
  const tail = String.fromCharCode(...(await bytes(body.slice(Math.max(0, body.size - end.length - 2)))))
  const start = fileStart + 4,
    stop = body.size - end.length - (tail.endsWith('\r\n') ? 2 : 0)
  if (stop <= start || !tail.replace(/\r\n$/, '').endsWith(end)) throw invalid()
  const form = new FormData()
  form.set('data', metadata)
  form.set('0', new File([body.slice(start, stop, mime)], 'preview', { type: mime }))
  return form
}
