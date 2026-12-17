import { useEffect, useState } from 'react'
export function PdfPage({ file, ready, fail }: { file: File; ready: () => void; fail: (v: string) => void }) {
  const [url, set] = useState('')
  useEffect(() => {
    const url = URL.createObjectURL(file)
    set(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return url ? (
    <iframe
      title="PDF preview"
      style={{ width: '100%', height: '100%', border: 0 }}
      src={url}
      onLoad={ready}
      onError={() => fail('Could not open this PDF.')}
    />
  ) : null
}
