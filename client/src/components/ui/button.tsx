import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  // v4 / Κουμπί (Figma 21:5942): radius 4, label/console, 2px focus ring
  // with a 2px gap, 40% when disabled. Touch screens get 44px from the
  // pointer:coarse rule in index.css.
  "inline-flex items-center justify-center whitespace-nowrap rounded-sm ag-label-console ring-offset-background transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Κύριο: the strong action (surface/inverse in Agora, the accent in
        // the other themes), so every default button follows the theme.
        default: "bg-strong text-strong-fg hover:opacity-90",
        // Ψηφοφορία: the proposal navy, only for casting a vote.
        vote: "bg-ag-vote-solid text-ag-vote-on-solid hover:opacity-90",
        destructive:
          "bg-kata text-ag-vote-on-solid hover:opacity-90",
        // Δευτερεύον
        outline:
          "border border-line bg-surface text-ink hover:border-line-strong hover:bg-sunken",
        secondary:
          "border border-line bg-surface text-ink hover:border-line-strong hover:bg-sunken",
        // Ghost
        ghost: "text-ink hover:bg-sunken",
        link: "text-kyanos underline-offset-4 hover:underline hover:text-kyanos-deep",
        solid: "bg-surface text-kyanos hover:bg-kyanos-wash",
      },
      size: {
        default: "h-[34px] gap-1.5 pl-3 pr-3.5 [&_svg]:size-4",
        sm: "h-7 gap-1 pl-[9px] pr-[11px] ag-label-link [&_svg]:size-3.5",
        // Αφή: the touch size, wherever a control must be 44px.
        lg: "h-11 gap-2 pl-3.5 pr-4 [&_svg]:size-[18px]",
        icon: "h-[34px] w-[30px] [&_svg]:size-[18px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
