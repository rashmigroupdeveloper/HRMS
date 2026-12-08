import { useMutation, useQuery } from '@tanstack/react-query'
import { PackageCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormError } from '@/components/FormError'
import { AssetsSkeleton } from '@/components/skeletons/assets/AssetsSkeleton'
import { formatDate } from '@/lib/utils'
import { orpc } from '@/lib/orpc'
export function OwnAssetsPage(){
  const q=useQuery(orpc.assets.own.queryOptions()),ack=useMutation(orpc.assets.acknowledge.mutationOptions({onSuccess:()=>{void q.refetch()}}))
  return <div className="home-dashboard space-y-4"><header><h1 className="page-title">My equipment</h1><p className="mt-1 text-sm text-muted-foreground">Your issue receipts and return history.</p></header><FormError error={q.error??ack.error}/>{q.isPending&&<AssetsSkeleton/>}{q.data&&!q.isError&&<section className="home-panel p-4 sm:p-5">{q.data.length?q.data.map(a=><div key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-4"><div className="flex min-w-0 items-center gap-3"><PackageCheck aria-hidden className="size-7 shrink-0 text-muted-foreground"/><div className="min-w-0"><h2 className="break-words font-medium">{[a.asset.brand,a.asset.model].filter(Boolean).join(' ')||a.asset.category.name}</h2><p className="mt-1 text-xs text-muted-foreground">{a.asset.assetTag} · issued {formatDate(a.issuedAt)}</p><p className="mt-1 text-sm">{a.returnedAt?`Returned ${formatDate(a.returnedAt)}`:a.writtenOffAt?'Custody resolved by Finance':a.asset.serviceState==='LOST'?'Reported missing':'With you'}</p></div></div>{a.canAcknowledge&&a.asset.category.acknowledgementRequired?<Button variant="secondary" disabled={ack.isPending} onClick={()=>ack.mutate({id:a.id})}>Acknowledge receipt</Button>:a.acknowledgedAt?<span className="text-xs text-muted-foreground">Receipt acknowledged</span>:null}</div>):<p className="py-5 text-sm text-muted-foreground">No equipment has been issued to you.</p>}<p className="mt-4 text-xs text-muted-foreground">IT or Admin records physical returns after inspecting the equipment. Acknowledgement confirms your receipt; it does not record a return.</p></section>}</div>
}
