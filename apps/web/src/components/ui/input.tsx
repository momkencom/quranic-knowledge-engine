import * as React from "react"
import { cn } from "cn"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-[var(--radius)] border border-input border-b-border-strong bg-card px-3 py-1.5 text-base shadow-[0_1px_0_rgba(0,0,0,0.03)] transition-[border-color,box-shadow,background-color] duration-150 outline-none selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:h-9 md:text-sm dark:bg-input/20",
        "hover:border-border-strong",
        "focus-visible:border-ring focus-visible:border-b-2 focus-visible:border-b-primary focus-visible:ring-0",
        "aria-invalid:border-destructive aria-invalid:border-b-2 aria-invalid:border-b-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
