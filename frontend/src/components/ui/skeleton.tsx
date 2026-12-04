import { cn } from "cn"

// A placeholder can sit inside a paragraph or label. Keep phrasing markup, with the same block geometry as before.
function Skeleton({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="skeleton"
      className={cn("block animate-pulse rounded-md bg-muted", className)}
      {...props}
    />
  )
}

export { Skeleton }
