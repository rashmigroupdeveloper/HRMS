import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { formatDate } from '@/lib/utils'
import { switchReader, type MailSettings } from '../mail-settings-labels'

// The e-mails with one switch each, a card per group (the approval notices have their own table). The sign-in e-mails
// are listed too - always on, so nobody looks for their switch.
export function KindSwitches({ settings, saving, onSwitch }: { settings: MailSettings; saving: boolean; onSwitch: (keys: string[], enabled: boolean) => void }) {
  const { isOn, of } = switchReader(settings)
  const groups = settings.groups
    .map((group) => ({ group, types: settings.types.filter((t) => t.group === group && !t.perFeature) }))
    .filter((g) => g.types.length > 0)
  return (
    <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
      {groups.map(({ group, types }) => {
        const on = types.filter((t) => t.alwaysOn || isOn(t.type)).length
        return (
          <section key={group} className="surface-card p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-medium">{group}</h2>
              <p className="text-xs text-muted-foreground">
                {on} of {types.length} on
              </p>
            </div>
            <ul className="mt-2 divide-y divide-border/60">
              {types.map((t) => {
                const enabled = t.alwaysOn || isOn(t.type)
                const saved = of(t.type)
                return (
                  <li key={t.type} className="flex min-h-11 items-center gap-2.5 py-1.5">
                    <Checkbox
                      id={`mail-${t.type}`}
                      checked={enabled}
                      disabled={t.alwaysOn || !settings.mayChange || saving}
                      onCheckedChange={(checked) => onSwitch([t.type], checked === true)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-0.5">
                        <Label htmlFor={`mail-${t.type}`} className="text-sm font-normal">
                          {t.label}
                        </Label>
                        <InfoTip label={`About "${t.label}"`}>{t.about}</InfoTip>
                      </div>
                      {!enabled && saved && (
                        <p className="text-xs text-muted-foreground">
                          Off since {formatDate(saved.changedAt)}
                          {saved.changedBy && ` · ${saved.changedBy.name}`}
                        </p>
                      )}
                    </div>
                    {t.alwaysOn ? <Pill tone="neutral">Always on</Pill> : !enabled && <Pill tone="warning">Off</Pill>}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
