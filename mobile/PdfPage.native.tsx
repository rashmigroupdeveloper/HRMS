import { useEffect, useState } from 'react'
import { File as CacheFile, Paths } from 'expo-file-system'
import type Viewer from 'react-native-pdf'
export function PdfPage({ file, ready, fail }: { file: File; ready: () => void; fail: (v: string) => void }) {
  const [source, set] = useState<{ Pdf: typeof Viewer; uri: string }>()
  useEffect(() => {
    const reader = new FileReader()
    let cached: CacheFile | undefined,
      active = true
    reader.onload = () => {
      if (!active) return
      try {
        const Pdf = require('react-native-pdf').default as typeof Viewer
        cached = new CacheFile(
          Paths.cache,
          'review-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.pdf',
        )
        cached.create()
        cached.write(String(reader.result).split(',')[1], { encoding: 'base64' })
        set({ Pdf, uri: cached.uri })
      } catch {
        fail('PDF review needs the RashmiOne native build with the PDF viewer installed.')
      }
    }
    reader.onerror = () => fail('This file could not be read.')
    reader.readAsDataURL(file)
    return () => {
      active = false
      if (reader.readyState === 1) reader.abort()
      if (cached?.exists) cached.delete()
    }
  }, [file])
  if (!source) return null
  const { Pdf, uri } = source
  return (
    <Pdf
      style={{ flex: 1, width: '100%' }}
      trustAllCerts={false}
      source={{ uri, cache: false }}
      onLoadComplete={ready}
      onError={() => fail('Could not open this PDF.')}
    />
  )
}
