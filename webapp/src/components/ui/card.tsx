import * as React from "react";

import { cn } from "@/lib/utils";

export type CardTint = keyof typeof CARD_TINTS;

/** Pastel background + stronger same-hue border per box role (dark = translucent tint on navy). */
const CARD_TINTS = {
  none: "",
  blue: "border-blue-300/80 bg-blue-50/70 dark:border-blue-700/50 dark:bg-blue-950/35",
  indigo: "border-indigo-300/80 bg-indigo-50/70 dark:border-indigo-700/50 dark:bg-indigo-950/35",
  violet: "border-violet-300/80 bg-violet-50/70 dark:border-violet-700/50 dark:bg-violet-950/35",
  cyan: "border-cyan-300/80 bg-cyan-50/60 dark:border-cyan-700/50 dark:bg-cyan-950/30",
  teal: "border-teal-300/80 bg-teal-50/60 dark:border-teal-700/50 dark:bg-teal-950/30",
  emerald: "border-emerald-300/80 bg-emerald-50/70 dark:border-emerald-700/50 dark:bg-emerald-950/35",
  amber: "border-amber-300/90 bg-amber-50/70 dark:border-amber-700/50 dark:bg-amber-950/30",
  rose: "border-rose-300/80 bg-rose-50/70 dark:border-rose-700/50 dark:bg-rose-950/35",
  slate: "border-slate-300/80 bg-slate-50/70 dark:border-slate-600/40 dark:bg-slate-900/40",
} as const;

function Card({ className, tint = "none", ...props }: React.ComponentProps<"div"> & { tint?: CardTint }) {
  return (
    <div
      data-slot="card"
      className={cn(
        "bg-card text-card-foreground flex flex-col gap-6 rounded-xl border py-6 shadow-sm",
        CARD_TINTS[tint],
        className,
      )}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-header" className={cn("grid gap-1.5 px-6", className)} {...props} />;
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-title" className={cn("leading-none font-semibold", className)} {...props} />;
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-description" className={cn("text-muted-foreground text-sm", className)} {...props} />;
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("px-6", className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-footer" className={cn("flex items-center px-6", className)} {...props} />;
}

export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter };
