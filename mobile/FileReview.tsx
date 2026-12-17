import { useEffect, useState } from 'react'
import { View, Text, Modal, Image, Platform } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { getDocumentAsync } from 'expo-document-picker'
import { PdfPage } from './PdfPage'
import { ui } from './Workspace'
import { Action } from './RoleAccess'
import { paper } from './theme'
import { Bar } from './Live'

export async function pickDocument() {
  const result = await getDocumentAsync({
    type: ['application/pdf', 'image/jpeg', 'image/png'],
    copyToCacheDirectory: true,
    multiple: false,
  })
  if (result.canceled) return
  const asset = result.assets[0]
  const validate = (n: number) => {
    if (n > 5 * 1024 * 1024 || !n) throw Error('Choose a non-empty file up to 5 MB.')
  }
  if (asset.file) {
    validate(asset.file.size)
    return asset.file
  }
  if (Platform.OS === 'web') throw Error('Select a file from this device.')
  const { File: LocalFile } = await import('expo-file-system')
  const copy = new LocalFile(asset.uri)
  try {
    validate(copy.size)
    const blob = await (await fetch(asset.uri)).blob()
    return new File([blob], asset.name, { type: asset.mimeType || blob.type })
  } finally {
    if (copy.exists) copy.delete()
  }
}

export function FileReview({
  title,
  load,
  close,
  seen,
}: {
  title: string
  load: () => Promise<File>
  close: () => void
  seen?: () => void
}) {
  const [error, fail] = useState(''),
    [file, set] = useState<File>(),
    [image, url] = useState('')
  useEffect(() => {
    let current = true
    async function open() {
      const data = await load()
      if (!current) return
      if (data.type.startsWith('image/')) {
        const reader = new FileReader()
        reader.onload = () => {
          if (current) url(String(reader.result))
        }
        reader.onerror = () => fail('Cannot read the image.')
        reader.readAsDataURL(data)
      } else set(data)
    }
    open().catch((e) => {
      if (current) fail(e instanceof Error ? e.message : 'Cannot load this file.')
    })
    return () => {
      current = false
    }
  }, [])
  return (
    <Modal visible onRequestClose={close} animationType="fade">
      <SafeAreaView style={{ flex: 1, backgroundColor: paper, padding: 12, gap: 10 }}>
        <Text style={ui.body}>{title}</Text>
        <View style={{ flex: 1 }}>
          {error ? (
            <Text accessibilityRole="alert" style={ui.body}>
              {error}
            </Text>
          ) : image ? (
            <Image
              source={{ uri: image }}
              style={{ flex: 1 }}
              resizeMode="contain"
              onLoad={seen}
              onError={() => fail('Could not open this image.')}
            />
          ) : file ? (
            <PdfPage file={file} ready={() => seen?.()} fail={fail} />
          ) : (
            <View style={ui.card}>
              <Bar width={178} height={26} />
              <Bar width={230} />
              <Bar width={199} />
            </View>
          )}
        </View>
        <Action label="Close preview" run={close} />
      </SafeAreaView>
    </Modal>
  )
}
