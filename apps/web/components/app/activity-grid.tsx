"use client";

import { useMemo } from "react";
import { cn } from "@/lib/utils";

/** 12 weeks of activity, one square per day. Counts come from real records only. */
export function ActivityGrid({ data }: { data: Array<{ date: string; count: number }> }) {
  const days = useMemo(() => {
    const counts = new Map(data.map((item) => [item.date, item.count]));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() - 83);
    // Align the first column to Sunday so columns are weeks.
    start.setDate(start.getDate() - start.getDay());

    const cells: Array<{ date: string; count: number }> = [];
    for (let i = 0; i < 91; i++) {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      if (date > today) break;
      const key = date.toISOString().slice(0, 10);
      cells.push({ date: key, count: counts.get(key) ?? 0 });
    }
    return cells;
  }, [data]);

  const total = days.reduce((sum, day) => sum + day.count, 0);

  return (
    <div>
      <div className="flex gap-[3px] overflow-x-auto pb-1 scrollbar-thin">
        {/* Columns are weeks: CSS grid fills top-to-bottom, left-to-right. */}
        <div
          className="grid w-max grid-flow-col gap-[3px]"
          style={{ gridTemplateRows: "repeat(7, 11px)" }}
        >
          {days.map((day) => (
            <div
              key={day.date}
              title={`${day.date}: ${day.count} event${day.count === 1 ? "" : "s"}`}
              className={cn(
                "size-[11px] rounded-[2px] border border-border/60",
                day.count === 0 && "bg-muted/60",
                day.count === 1 && "bg-primary/30",
                day.count === 2 && "bg-primary/55",
                day.count >= 3 && "bg-primary/85"
              )}
            />
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {total} recorded event{total === 1 ? "" : "s"} in the last 12 weeks.
      </p>
    </div>
  );
}
