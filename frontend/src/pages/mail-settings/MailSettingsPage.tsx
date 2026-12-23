import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { SegmentedControl } from '@/components/SegmentedControl'
import { MailSettingsSkeleton } from '@/components/skeletons/mail-settings/MailSettingsSkeleton'
import { orpc } from '@/lib/orpc'
import { ApprovalSwitches } from './components/ApprovalSwitches'
import { BlockedAddresses } from './components/BlockedAddresses'
import { KindSwitches } from './components/KindSwitches'
import { MAIL_SETTINGS_TITLE, MAIL_TABS, approvalKey, switchReader, type MailSettings, type MailTab } from './mail-settings-labels'

// E-mail settings (the user, 2026-12-22): every kind of e-mail the system sends has a switch - the approval notices one
// per request type - and an address can be kept off every e-mail. One set for the whole group: E-mail settings View
// for all companies reads it, Edit changes it (the backend checks).
export function MailSettingsPage() {
  const queryClient = useQueryClient()
  const settings = useQuery(orpc.mailSettings.get.queryOptions())
  const [tab, setTab] = useState<MailTab>('kinds')
  const save = useMutation(orpc.mailSettings.setSwitches.mutationOptions({ onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.mailSettings.key() }) }))
  const onSwitch = (keys: string[], enabled: boolean) => save.mutate({ keys, enabled })
  const data = settings.data
  const counts = data && countsOf(data)

  return (
    <div className="space-y-4">
      <header className="flex min-h-12 flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div className="flex items-center gap-1">
          <h1 className="page-title">{MAIL_SETTINGS_TITLE}</h1>
          <InfoTip label="How the e-mail switches work">
            Every kind of e-mail the system sends has a switch. Switched off, that e-mail is not sent, not kept to be tried again, and one already waiting
            is dropped. Switching it on again later does not send what was missed. Nothing else changes: the approval, reminder or letter itself still
            happens in the app. The sign-in e-mails are always on. One set of switches for every company.
          </InfoTip>
        </div>
        {data && !data.mayChange && <p className="text-xs text-muted-foreground">View only - changing needs E-mail settings Edit for all companies.</p>}
      </header>
      <SegmentedControl
        label="Show"
        value={tab}
        onChange={setTab}
        options={MAIL_TABS.map((t) => ({ value: t.value, label: counts?.[t.value] ? `${t.label} · ${counts[t.value]}` : t.label }))}
      />
      <FormError error={settings.error ?? save.error} />
      {settings.isPending ? (
        <MailSettingsSkeleton tab={tab} label="Loading the e-mail settings" />
      ) : (
        data &&
        (tab === 'kinds' ? (
          <KindSwitches settings={data} saving={save.isPending} onSwitch={onSwitch} />
        ) : tab === 'approvals' ? (
          <ApprovalSwitches settings={data} saving={save.isPending} onSwitch={onSwitch} />
        ) : (
          <BlockedAddresses settings={data} />
        ))
      )}
    </div>
  )
}

// What each tab's label says once loaded: how many of its switches are off, how many addresses are listed
function countsOf(data: MailSettings): Record<MailTab, string | null> {
  const { isOn } = switchReader(data)
  const kindsOff = data.types.filter((t) => !t.perFeature && !t.alwaysOn && !isOn(t.type)).length
  const noticesOff = data.types.filter((t) => t.perFeature).reduce((n, t) => n + data.features.filter((f) => !isOn(approvalKey(t.type, f.feature))).length, 0)
  return {
    kinds: kindsOff ? `${kindsOff} off` : null,
    approvals: noticesOff ? `${noticesOff} off` : null,
    blocked: data.blocked.length ? String(data.blocked.length) : null,
  }
}
