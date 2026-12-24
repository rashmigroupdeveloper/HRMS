import { useContext, useEffect, useRef, useState } from 'react'
import { Text, View, TextInput, ScrollView, Animated, useWindowDimensions } from 'react-native'
import {
  BadgeCheck,
  FileText,
  GraduationCap,
  Landmark,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react-native'
import { FileReview } from './FileReview'
import { rpc } from './hrms'
import { dateText, words, type LiveData } from './Live'
import { useReduced, PageSwap, Rise, Spin, Tap } from './Motion'
import { ink, paper, tints, type Tint } from './theme'
import { Panorama, Segments, chosen, ui } from './Workspace'
import { Pane, useWide } from './layout'

type Doc = NonNullable<LiveData['documents']>[number]
export type Sheet = {
  key: string
  kind: string
  title: string
  status: string
  tone: 'ok' | 'wait' | 'no' | 'muted'
  file: string
  detail: string
  when: string
  note?: string
  by?: string
  open?: boolean
}

const samples: Sheet[] = [
  {
    key: 'appointment',
    kind: 'SIGNED_OFFER_LETTER',
    title: 'Appointment letter',
    status: 'Verified',
    tone: 'ok',
    file: 'Appointment-letter.pdf',
    detail: '240 KB',
    when: '15 Jun 2025',
    by: 'HR',
  },
  {
    key: 'identity',
    kind: 'PAN_COPY',
    title: 'PAN copy',
    status: 'Verified',
    tone: 'ok',
    file: 'PAN.pdf',
    detail: '180 KB',
    when: '15 Jun 2025',
    by: 'You',
  },
  {
    key: 'bank',
    kind: 'BANK_PROOF',
    title: 'Bank proof',
    status: 'Pending',
    tone: 'wait',
    file: 'Bank-proof.pdf',
    detail: '96 KB',
    when: '2 Dec 2026',
    by: 'You',
  },
]

function bytes(n: number) {
  if (n < 1024) return n + ' B'
  if (n < 1048576) return Math.round(n / 1024) + ' KB'
  return (n / 1048576).toFixed(1) + ' MB'
}
function day(v: Date | string | null | undefined) {
  if (!v) return ''
  const d = v instanceof Date ? v : new Date(v)
  return Number.isNaN(+d) ? '' : dateText(d)
}
function mark(type: string) {
  if (type === 'PHOTO') return UserRound
  if (/BANK/.test(type)) return Landmark
  if (/MEDICAL/.test(type)) return Stethoscope
  if (/EDUCATION|CLASS_|GRADUATION|EXPERIENCE/.test(type)) return GraduationCap
  if (/EPF|ESIC|GRATUITY|BGV|POLICE/.test(type)) return ScrollText
  if (/AADHAAR|PAN|PASSPORT|VISA|LICENCE|PERMIT/.test(type)) return ShieldCheck
  if (/SIGNED|OFFER|JOINING/.test(type)) return BadgeCheck
  return FileText
}
function sheetOf(doc: Doc): Sheet {
  const removed = doc.isDeleted
  const status = doc.locked ? 'Restricted' : removed ? 'Removed' : words(doc.verificationStatus)
  const tone = doc.locked
    ? 'muted'
    : removed || doc.verificationStatus === 'REJECTED'
      ? 'no'
      : doc.verificationStatus === 'PENDING'
        ? 'wait'
        : 'ok'
  return {
    key: String(doc.id),
    kind: doc.type,
    title: words(doc.type),
    status,
    tone,
    file: doc.fileName ?? 'File hidden',
    detail: [bytes(doc.sizeBytes), doc.mimeType].filter(Boolean).join(' · '),
    when: day(doc.createdAt),
    note: doc.rejectionReason ?? (removed ? (doc.deleteReason ?? undefined) : undefined),
    by: doc.uploadedBy?.name,
    open: !!doc.fileName && !doc.locked && !removed,
  }
}

function toneColor(tone: Sheet['tone'], accent: string, deep: string) {
  if (tone === 'wait') return accent
  if (tone === 'no') return '#A5392F'
  if (tone === 'muted') return '#656560'
  return deep
}

// A blank page standing for the file until it is opened.
function Page({ item, tint, sample }: { item: Sheet; tint: Tint; sample: boolean }) {
  const [accent, soft, , , deep] = tints[tint]
  const Icon = mark(item.kind)
  return (
    <View style={{ flex: 1, backgroundColor: soft, borderRadius: 20, overflow: 'hidden', alignItems: 'center', paddingTop: 24 }}>
      <View style={{ flex: 1, width: '76%', maxWidth: 330, backgroundColor: 'white', borderTopLeftRadius: 8, borderTopRightRadius: 8, padding: 22, gap: 13, boxShadow: '0 8px 26px rgba(50,40,10,.13)' }}>
        <View style={[ui.round, { backgroundColor: soft }]}>
          <Icon size={20} color={deep} />
        </View>
        <Text style={ui.title}>{item.title}</Text>
        {[96, 88, 92, 54].map((w) => (
          <View key={w} style={{ width: `${w}%`, height: 7, borderRadius: 4, backgroundColor: '#EEEBE3' }} />
        ))}
      </View>
      <View style={[ui.button, { position: 'absolute', bottom: 16, backgroundColor: item.open ? accent : 'white' }]}>
        <Text style={ui.body}>{item.open ? 'Read it here' : sample ? 'Sample · no file' : 'File not available'}</Text>
      </View>
    </View>
  )
}

export function DocumentSheet({ item, tint, live }: { item: Sheet; tint: Tint; live?: LiveData }) {
  const [preview, show] = useState(false)
  const beside = useContext(Pane)
  const { height } = useWindowDimensions()
  const [accent] = tints[tint]
  const file = (
    <FileReview
      inline={beside}
      title={item.file}
      close={() => show(false)}
      load={() => rpc.employees.documents.download({ id: Number(item.key) })}
    />
  )
  const reading = preview && !!live?.foreground && !!item.open
  const facts = [
    ['Added', item.when],
    ['File', item.detail],
    ['Uploaded by', item.by],
  ].filter(([, text]) => text)
  return (
    <>
      <View style={[ui.card, { backgroundColor: ink, gap: 8 }]}>
        <Text style={[ui.label, { color: accent }]}>{item.status}</Text>
        <Text style={[ui.title, { color: 'white' }]}>{item.title}</Text>
        <Text style={[ui.body, { color: 'white' }]}>{item.file}</Text>
        {beside && <Text style={[ui.label, { color: '#D9D6CD' }]}>{facts.map(([label, text]) => (label === 'File' ? text : label + ' ' + text)).join(' · ')}</Text>}
      </View>
      {!!item.note && (
        <View style={ui.card}>
          <Text style={ui.label}>Reason</Text>
          <Text selectable style={ui.body}>
            {item.note}
          </Text>
        </View>
      )}
      {beside ? (
        // The file is read here, with the list still in view.
        <View style={{ height: Math.max(300, height - 390) }}>
          {reading ? (
            file
          ) : item.open ? (
            <Tap label="View document" onPress={() => show(true)} style={{ flex: 1 }}>
              <Page item={item} tint={tint} sample={!live} />
            </Tap>
          ) : (
            <Page item={item} tint={tint} sample={!live} />
          )}
        </View>
      ) : (
        <>
          <View style={ui.card}>
            {facts.map(([label, text]) => (
              <View key={label} style={[ui.row, { alignItems: 'flex-start' }]}>
                <Text style={[ui.label, { flex: 2 }]}>{label}</Text>
                <Text selectable style={[ui.body, { flex: 3, textAlign: 'right' }]}>
                  {text}
                </Text>
              </View>
            ))}
          </View>
          {reading && file}
          {item.open && (
            <Tap label="View document" onPress={() => show(true)}>
              <View style={[ui.button, { backgroundColor: accent }]}>
                <Text style={ui.body}>View document</Text>
              </View>
            </Tap>
          )}
        </>
      )}
    </>
  )
}

function folder(type: string) {
  if (/BANK|EPF|ESIC|GRATUITY/.test(type)) return 'Finance'
  if (/AADHAAR|PAN|PASSPORT|VISA|LICENCE|PHOTO|PERMIT/.test(type)) return 'Identity'
  if (/MEDICAL|HEALTH/.test(type)) return 'Medical'
  if (/EDUCATION|CLASS_|GRADUATION/.test(type)) return 'Education'
  return 'Work'
}
function Folder({
  name,
  count,
  tint,
  picked,
  choose,
}: {
  name: string
  count: number
  tint: Tint
  picked: boolean
  choose: () => void
}) {
  const [a, soft, l, , deep] = tints[tint]
  const y = useRef(new Animated.Value(picked ? 1 : 0)).current
  const reduced = useReduced()
  useEffect(() => {
    if (reduced) y.setValue(+picked)
    else Animated.spring(y, { toValue: +picked, stiffness: 245, damping: 21, useNativeDriver: true }).start()
  }, [picked, reduced, y])
  return (
    <Tap label={name + ' folder'} selected={picked} onPress={choose}>
      <View style={{ width: 108, height: 106, paddingTop: 13 }}>
        <View style={{ height: 78, borderRadius: 17, backgroundColor: picked ? deep : l }}>
          <View style={{ width: 48, height: 18, backgroundColor: picked ? deep : l, borderRadius: 10, top: -6 }} />
          {[0, 1].map((i) => (
            <Animated.View
              key={i}
              style={{
                position: 'absolute',
                left: 9,
                right: 9,
                top: 9 + i * 6,
                height: 49,
                borderRadius: 8,
                backgroundColor: i ? 'white' : soft,
                transform: [{ translateY: Animated.multiply(y, -11) }, { rotate: i ? '3deg' : '-5deg' }],
              }}
            >
              <View style={{ margin: 6, height: 3, width: 34, borderRadius: 2, backgroundColor: l }} />
            </Animated.View>
          ))}
          <View
            style={{
              position: 'absolute',
              top: 24,
              height: 60,
              width: '100%',
              borderRadius: 15,
              backgroundColor: picked ? ink : a,
              padding: 10,
              justifyContent: 'space-between',
            }}
          >
            <Text style={[ui.body, { color: picked ? a : ink }]}>{name}</Text>
            <Text style={[ui.label, { color: picked ? paper : deep }]}>
              {count} {count === 1 ? 'file' : 'files'}
            </Text>
          </View>
        </View>
      </View>
    </Tap>
  )
}

export function Documents({
  selected,
  live,
  tint,
  active,
  onOpen,
}: {
  selected?: string | number
  live?: LiveData
  tint: Tint
  active: boolean
  onOpen: (item: Sheet) => void
}) {
  const [query, search] = useState(''),
    [group, choose] = useState('')
  const [tab, select] = useState(0)
  const [docs, setDocs] = useState(live?.documents)
  const [problem, fail] = useState('')
  useEffect(() => {
    setDocs(live?.documents)
  }, [live?.documents])
  const [busy, wait] = useState(false)
  const [accent, soft, , , deep] = tints[tint]
  const rows = live ? docs?.filter((d) => !d.isDeleted || tab === 2).map(sheetOf) : samples
  const shown = !rows
    ? undefined
    : tab === 1
      ? rows.filter((r) => r.tone === 'wait' || r.tone === 'no')
      : tab === 2
        ? rows.filter((r) => r.status === 'Removed')
        : rows.filter((r) => r.status !== 'Removed')
  const folders = [...new Set(shown?.map((r) => folder(r.kind)))]
  const filtered = shown?.filter(
    (r) =>
      (!group || group === folder(r.kind)) &&
      [r.title, r.status, r.file, folder(r.kind)].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const current = rows?.filter((r) => r.status !== 'Removed')
  // With room beside the list, the file that needs attention is already open, else the first one. Once, so closing it
  // leaves it closed.
  const { wide } = useWide()
  const offered = useRef(false)
  useEffect(() => {
    if (!wide || !active || offered.current || !current?.length) return
    offered.current = true
    if (selected === undefined) onOpen(current.find((r) => r.tone === 'no') ?? current.find((r) => r.tone === 'wait') ?? current[0])
  })
  const verified = current?.filter((r) => r.status === 'Verified').length
  async function reload() {
    if (!live || busy) return
    wait(true)
    fail('')
    try {
      choose('')
      setDocs(await rpc.employees.documents.list({ employeeCode: live.me.employeeCode }))
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not refresh documents.')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <View style={[ui.card, { backgroundColor: soft, overflow: 'hidden', gap: 6 }]}>
        <Panorama subject="papers" tint={tint} active={active} />
        <View style={ui.row}>
          <View style={ui.inline}>
            <FileText color={deep} size={17} />
            <Text style={[ui.label, { color: deep }]}>Document vault</Text>
          </View>
          {!!live && (
            <Tap label="Refresh documents" onPress={reload}>
              <View style={[ui.round, { backgroundColor: 'white' }]}>
                <Spin on={busy}>
                  <RefreshCw size={16} color={ink} />
                </Spin>
              </View>
            </Tap>
          )}
        </View>
        <Text style={[ui.big, { width: '66%' }]} numberOfLines={1} adjustsFontSizeToFit>
          {current ? (current.length === 1 ? '1 file' : current.length + ' files') : '—'}
        </Text>
        <Text style={ui.body}>{current ? verified + ' verified' : 'Unavailable'}</Text>
      </View>
      <Segments
        items={['Current', 'Needs review', 'Removed']}
        index={tab}
        select={(i) => {
          select(i)
          choose('')
          search('')
        }}
        tint={tint}
      />
      <TextInput
        style={[ui.field, { backgroundColor: 'white', borderRadius: 19 }]}
        placeholder="Search the vault"
        accessibilityLabel="Search the vault"
        value={query}
        onChangeText={search}
      />
      {folders.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {folders.map((name) => (
            <Folder
              key={name}
              tint={tint}
              name={name}
              count={shown!.filter((r) => folder(r.kind) === name).length}
              picked={group === name}
              choose={() => choose(group === name ? '' : name)}
            />
          ))}
        </ScrollView>
      )}
      {!!problem && <Text style={ui.body}>{problem}</Text>}
      <PageSwap page={tab * 10 + folders.findIndex((name) => name === group) + 1}>
        <View style={ui.card}>
          <Text style={ui.title}>{group || ['On file', 'Waiting or sent back', 'Removed files'][tab]}</Text>
          {!shown &&
            [1, 2, 3].map((n) => (
              <View key={n} style={{ height: 64, borderRadius: 16, backgroundColor: paper }} />
            ))}
          {!!shown && !shown.length && (
            <Text style={ui.body}>
              {rows
                ? ['Nothing on file yet.', 'Nothing waiting for review.', 'No removed documents.'][tab]
                : 'Records unavailable. Refresh to try again.'}
            </Text>
          )}
          {!!shown?.length && !filtered?.length && <Text style={ui.label}>No matching files</Text>}
          {filtered?.map((item, i) => {
            const Icon = mark(item.kind)
            const color = item.tone === 'ok' ? deep : ink
            return (
              <Rise key={item.key} delay={Math.min(i, 6) * 40}>
                <Tap label={'Open ' + item.title} onPress={() => onOpen(item)}>
                  <View style={[ui.rule, { gap: 8, paddingBottom: 4 }, item.key === selected && chosen(soft)]}>
                    <View style={ui.row}>
                      <View style={[ui.round, { backgroundColor: soft, width: 40, height: 40 }]}>
                        <Icon size={17} color={deep} />
                      </View>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={ui.body}>{item.title}</Text>
                        <Text style={ui.label}>{[item.when, item.detail].filter(Boolean).join(' · ')}</Text>
                      </View>
                      <View
                        style={{
                          borderRadius: 14,
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          backgroundColor: item.tone === 'wait' ? accent : paper,
                        }}
                      >
                        <Text style={[ui.label, { color }]}>{item.status}</Text>
                      </View>
                    </View>
                  </View>
                </Tap>
              </Rise>
            )
          })}
        </View>
      </PageSwap>
    </>
  )
}
