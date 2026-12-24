import * as React from "react"

import { cn } from "@/lib/utils"

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-[42px] w-full rounded-sm border border-line-strong bg-surface px-3 py-2.5 ag-reading-comment text-ink placeholder:text-ink-faint focus-visible:outline-none focus-visible:border-transparent focus-visible:shadow-[inset_0_0_0_2px_hsl(var(--ring))] disabled:cursor-not-allowed disabled:opacity-50 transition-colors duration-150",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
