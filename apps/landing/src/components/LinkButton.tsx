import type { ComponentProps } from "react";
import { linkTarget } from "@/lib/links";
import { cn } from "@/lib/utils";

const VARIANTS = {
  primary: "bg-primary text-on-primary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary-hover",
  light: "bg-white text-text-primary ring-1 ring-black/5 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/90",
  glass: "bg-white/25 text-white ring-1 ring-white/40 backdrop-blur-md [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/35",
} as const;

/** A link styled as the pill button of the design (Button/Primary, Button/Secondary). Press scales to 0.97. */
export function LinkButton({ variant = "primary", className, ...props }: ComponentProps<"a"> & { variant?: keyof typeof VARIANTS }) {
  return (
    <a
      {...linkTarget(props.href)}
      {...props}
      className={cn(
        "inline-flex h-11 items-center justify-center rounded-full px-5 text-[15px] font-medium whitespace-nowrap transition-[background-color,transform] duration-150 active:scale-[0.97]",
        VARIANTS[variant],
        className,
      )}
    />
  );
}
