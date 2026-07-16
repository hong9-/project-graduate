import { PHASE_LABELS, PHASES } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Happy path chips; Failed renders as a standalone red chip when active. */
const HAPPY_PATH = ["Open", "RevealPending", "Revealed", "Contracted", "Inspected", "Settled"];

export function PhaseStepper({ phase }: { phase: number }) {
  const name = PHASES[phase];
  const failed = name === "Failed";
  const activeIdx = HAPPY_PATH.indexOf(name === "Closed" ? "RevealPending" : name);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {HAPPY_PATH.map((p, i) => (
        <span
          key={p}
          className={cn(
            "rounded-full border px-2.5 py-0.5 text-xs",
            failed
              ? "text-muted-foreground"
              : i < activeIdx
                ? "border-success/40 text-success"
                : i === activeIdx
                  ? "border-primary bg-primary text-primary-foreground"
                  : "text-muted-foreground",
          )}
        >
          {PHASE_LABELS[p]}
        </span>
      ))}
      {failed && (
        <span className="border-destructive bg-destructive rounded-full border px-2.5 py-0.5 text-xs text-white">
          {PHASE_LABELS.Failed}
        </span>
      )}
    </div>
  );
}
