import { useQuery } from '@tanstack/react-query'
import { HardDrive, Laptop, Monitor, Smartphone, Usb } from 'lucide-react'
import { fileToDataUrl } from '@/lib/utils'
import { AssetPhotoSkeleton } from '@/components/skeletons/assets/AssetsSkeleton'
import { client } from '@/lib/orpc'
export function AssetPhoto({ asset, large=false }: { asset:{id:number;hasImage:boolean;updatedAt:Date;brand:string|null;model:string|null;category:{name:string}};large?:boolean }) {
  const photo=useQuery({queryKey:['asset-photo',asset.id,asset.updatedAt.toISOString()],queryFn:async()=>fileToDataUrl(await client.assets.image({id:asset.id})),enabled:asset.hasImage,staleTime:Infinity})
  const url=photo.data
  const category=asset.category.name.toLowerCase(),Icon=/usb|pen.?drive/.test(category)?Usb:/phone|mobile/.test(category)?Smartphone:/monitor|display/.test(category)?Monitor:/laptop|notebook|macbook/.test(category)?Laptop:HardDrive
  return <div className={`group/photo relative grid place-items-center overflow-hidden w-full shrink-0 rounded-xl bg-linear-to-br from-surface-2 via-card to-gold-soft/40 ${large?'h-44 sm:h-52':'h-24 sm:h-28'}`}>
    {asset.hasImage&&photo.isPending?<AssetPhotoSkeleton/>:asset.hasImage&&url&&!photo.isError?<img src={url} alt={[asset.brand,asset.model,asset.category.name].filter(Boolean).join(' ')} className="h-full w-full object-contain p-3 transition-transform duration-500 ease-out group-hover/photo:scale-105 motion-reduce:transform-none"/>:<div className="flex flex-col items-center gap-2 text-muted-foreground"><Icon className={large?'size-14':'size-10'} strokeWidth={1.2} aria-hidden/><span className="text-xs">{photo.isError?'Photo unavailable':asset.hasImage?'Product photo':asset.brand??asset.category.name}</span></div>}
  </div>
}
