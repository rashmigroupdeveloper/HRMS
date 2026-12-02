import { useCompanyLogo } from '@/hooks/useCompanyLogo'
import { cn } from '@/lib/utils'

// One shared metadata query per app; assets are cached by company revision and never reveal storage paths.
export function CompanyLogo({ companyId, code, className }: { companyId: number; code: string; className?: string }) {
  const logo = useCompanyLogo(companyId)
  return <span aria-hidden className={cn('grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface-2 px-1 text-xs font-semibold text-foreground', className)}>
    {logo ? <img src={logo} alt="" className="size-full object-contain p-1" /> : <span className="max-w-full truncate">{code}</span>}
  </span>
}
