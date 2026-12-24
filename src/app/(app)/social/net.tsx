import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { NETWORKS, network, type Network } from "@/lib/social";

/** A small lettered tile for a network. Its name is always there for screen readers, and next to it wherever there's room. */
export function NetTile({ n, size = 18, done, faded, className }: { n: Network; size?: number; done?: boolean; faded?: boolean; className?: string }) {
  const i = network(n);
  return (
    <span className={cn("relative inline-grid shrink-0 place-items-center rounded-[5px] font-semibold leading-none text-white", faded && "opacity-45", className)} style={{ width: size, height: size, background: i.color, fontSize: Math.round(size * (i.short.length > 1 ? 0.5 : 0.62)) }} title={i.name}>
      <span aria-hidden>{i.short}</span>
      <span className="sr-only">
        {i.name}
        {done ? ", posted" : ""}
      </span>
      {done && (
        <span className="absolute -bottom-1 -right-1 grid size-3 place-items-center rounded-full bg-success text-white ring-2 ring-surface" aria-hidden>
          <Check className="size-2" strokeWidth={4} />
        </span>
      )}
    </span>
  );
}

/** Pick where a post goes. */
export function NetPicker({ value, onChange, locked = [], disabled }: { value: Network[]; onChange: (v: Network[]) => void; locked?: Network[]; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Where to post">
      {NETWORKS.map(({ key, name }) => {
        const on = value.includes(key);
        const fixed = locked.includes(key);
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            disabled={disabled || fixed}
            title={fixed ? "Already posted there" : undefined}
            onClick={() => onChange(on ? value.filter((x) => x !== key) : NETWORKS.map((x) => x.key).filter((x) => x === key || value.includes(x)))}
            className={cn("flex min-h-10 items-center gap-2 rounded-md border px-2.5 text-[13.5px] transition-colors disabled:cursor-default", on ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border text-muted-foreground hover:border-border-strong hover:text-foreground")}
          >
            <NetTile n={key} faded={!on} done={fixed} />
            <span aria-hidden>{key === "google" ? "Google" : name}</span>
          </button>
        );
      })}
    </div>
  );
}
