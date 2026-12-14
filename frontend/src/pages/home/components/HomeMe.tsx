import { AddProfilePhoto } from '@/components/AddProfilePhoto'
import { HomeMeSkeleton } from '@/components/skeletons/home/HomeWidgetsSkeleton'
import { cn } from '@/lib/utils'
import { CornerLink, TILE } from './HomeParts'
import { Landscape } from '@/components/layout/Landscape'
import { useMyPhoto } from './useMyPhoto'

export function HomeMe({ name, employeeCode, job, joined }: { name: string; employeeCode: string; job: string; joined: Date | null }) {
  const photo = useMyPhoto(employeeCode)
  if (photo.pending) return <HomeMeSkeleton />
  return (
    <section className={cn(TILE, 'home-me relative isolate min-h-72 p-0 text-white')}>
      <Landscape />
      <div aria-hidden className="home-me-fade absolute inset-0 -z-10" />
      <div className="home-me-ink flex items-start justify-between gap-2 p-4">
        {!photo.url
          ? <AddProfilePhoto employeeCode={employeeCode} />
          : photo.waitingForHr ? <span className="home-me-glass inline-flex min-h-8 items-center rounded-full px-3 text-xs">Waiting for HR check</span> : <span />}
        <CornerLink to="/ess/me" label="Open my profile" dark />
      </div>
      <div className="mt-auto min-w-0 bg-gradient-to-t from-black/40 to-transparent px-5 pb-5">
        {photo.url && <img src={photo.url} alt={`Photo of ${name}`} className="home-me-photo mb-3 size-20 rounded-full border-[3px] border-white/90 object-cover object-[center_22%] shadow-lg" />}
        <h2 className="text-[26px] [overflow-wrap:anywhere] leading-tight">{name}</h2>
        {job && <p className="mt-1 text-xs text-white/90">{job}</p>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-xs whitespace-nowrap text-white/80">{joined && <>Since {joined.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short', year: 'numeric' })}{tenureOf(joined)}</>}</span>
          <span className="shrink-0 rounded-full border border-white/55 px-3 py-1 text-xs tabular-nums">{employeeCode}</span>
        </div>
      </div>
    </section>
  )
}

function tenureOf(joined: Date) {
  const now = new Date()
  const months = (now.getUTCFullYear() - joined.getUTCFullYear()) * 12 + now.getUTCMonth() - joined.getUTCMonth() - (now.getUTCDate() < joined.getUTCDate() ? 1 : 0)
  if (months < 1) return ''
  if (months < 12) return ` · ${months} mo`
  return ` · ${Math.floor(months / 12)} yr${months < 24 ? '' : 's'}`
}
