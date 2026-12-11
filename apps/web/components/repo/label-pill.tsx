import type { LabelSummary } from "@devtrack/shared";

/**
 * Label colours come from the database as six hex digits. They are applied as
 * inline colours with a fixed alpha, never as untrusted HTML.
 */
export function LabelPill({ label }: { label: Pick<LabelSummary, "name" | "color"> }) {
  const color = /^[0-9a-fA-F]{6}$/.test(label.color) ? `#${label.color}` : "#8b5cf6";
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
      style={{ borderColor: `${color}66`, backgroundColor: `${color}1f`, color }}
    >
      {label.name}
    </span>
  );
}
