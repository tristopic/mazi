import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-sm border py-[3px] pl-1.5 pr-[7px] ag-label-chip transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 [&_svg]:size-3.5",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-kyanos-wash text-ink",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary",
        destructive:
          "border-transparent bg-kata-wash text-kata hover:bg-kata-wash",
        outline: "border-line text-ink-soft",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
