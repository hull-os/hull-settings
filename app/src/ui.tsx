import { EmptyState, Icon, PageHeader, SectionCard } from "@chris/ui";
import type { ReactNode } from "react";

// Thin aliases so the pages keep their names; the real components live in @chris/ui.
export { PageHeader };
export const Section = SectionCard;
export const Empty = EmptyState;

export function Loading({ error }: { error: string | null }) {
  return <EmptyState>{error ? `Could not read this: ${error}` : "Reading…"}</EmptyState>;
}

/** A whole card that opens a page: its picture fills it edge to edge (no padding), with the name and current choice
 *  along the bottom. Anywhere on the card opens it. */
export function PageCard({ title, value, onOpen, children }: { title: string; value: ReactNode; onOpen: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${title}: ${typeof value === "string" ? value : ""}`}
      className="group relative block aspect-video w-full overflow-hidden text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ backgroundColor: "var(--color-desktop)", boxShadow: "inset 0 0 0 1px var(--color-border)" }}
    >
      {children}
      <span className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-border bg-(--color-surface) px-3 py-2 transition-colors group-hover:bg-(--color-hover)">
        <span className="min-w-0">
          <span className="block text-sm font-medium leading-tight">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{value}</span>
        </span>
        <Icon name="chevron-right" className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
      </span>
    </button>
  );
}
