import { InfoTip } from '@/components/InfoTip'
import { Checkbox } from '@/components/ui/checkbox'
import { ALL_HEADING, EVERY_REQUEST_TYPE, REQUEST_TYPE_HEADING, approvalKey, switchReader, type MailSettings } from '../mail-settings-labels'

// The approval service's notices: one switch per notice and request type. The first row and the "All" column switch a
// whole column or row at once.
export function ApprovalSwitches({ settings, saving, onSwitch }: { settings: MailSettings; saving: boolean; onSwitch: (keys: string[], enabled: boolean) => void }) {
  const { isOn } = switchReader(settings)
  const notices = settings.types.filter((t) => t.perFeature)
  const disabled = !settings.mayChange || saving
  const rowKeys = (feature: string) => notices.map((n) => approvalKey(n.type, feature))
  const columnKeys = (type: string) => settings.features.map((f) => approvalKey(type, f.feature))
  const everyKey = settings.features.flatMap((f) => rowKeys(f.feature))
  const allOn = (keys: string[]) => keys.every(isOn)
  // (the checkbox is a flex box: centred by its margins, not by text-center)
  const cell = 'px-2 py-2 text-center [&_[data-slot=checkbox]]:mx-auto'
  return (
    <section className="surface-card overflow-x-auto p-2 sm:p-3">
      <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col" className="px-2 py-2 text-left font-medium">
              {REQUEST_TYPE_HEADING}
            </th>
            <th scope="col" className={`${cell} font-medium`}>
              {ALL_HEADING}
            </th>
            {notices.map((n) => (
              <th key={n.type} scope="col" className={`${cell} font-medium`}>
                <span className="inline-flex items-center gap-0.5">
                  {n.label}
                  <InfoTip label={`About "${n.label}"`}>{n.about}</InfoTip>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="bg-surface-2/60">
            <th scope="row" className="rounded-l-xl px-2 py-2 text-left font-medium">
              {EVERY_REQUEST_TYPE}
            </th>
            <td className={cell}>
              <Checkbox aria-label="Every approval notice" checked={allOn(everyKey)} disabled={disabled} onCheckedChange={(checked) => onSwitch(everyKey, checked === true)} />
            </td>
            {notices.map((n, i) => (
              <td key={n.type} className={`${cell} ${i === notices.length - 1 ? 'rounded-r-xl' : ''}`}>
                <Checkbox
                  aria-label={`${n.label} - every request type`}
                  checked={allOn(columnKeys(n.type))}
                  disabled={disabled}
                  onCheckedChange={(checked) => onSwitch(columnKeys(n.type), checked === true)}
                />
              </td>
            ))}
          </tr>
          {settings.features.map((f) => {
            const keys = rowKeys(f.feature)
            const on = keys.filter(isOn).length
            return (
              <tr key={f.feature}>
                <th scope="row" className="border-t border-border/60 px-2 py-2 text-left font-normal">
                  {f.label}
                  {on < keys.length && <span className="ml-2 text-xs text-warning-ink">{on === 0 ? 'all off' : `${keys.length - on} off`}</span>}
                </th>
                <td className={`${cell} border-t border-border/60`}>
                  <Checkbox aria-label={`${f.label} - every notice`} checked={on === keys.length} disabled={disabled} onCheckedChange={(checked) => onSwitch(keys, checked === true)} />
                </td>
                {notices.map((n) => (
                  <td key={n.type} className={`${cell} border-t border-border/60`}>
                    <Checkbox
                      aria-label={`${n.label} - ${f.label}`}
                      checked={isOn(approvalKey(n.type, f.feature))}
                      disabled={disabled}
                      onCheckedChange={(checked) => onSwitch([approvalKey(n.type, f.feature)], checked === true)}
                    />
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
