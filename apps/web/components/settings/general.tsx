"use client";

import { isDateStr } from "@stellar/shared";
import { useMemo } from "react";
import { SegmentedControl } from "@/components/ui/segmented";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { useSettings, useToday } from "@/lib/client/data/hooks";
import { updateSettings } from "@/lib/client/data/settings";
import { zones } from "@/lib/client/zones";
import { InlineSelect, Row, rowInput, Rows } from "./parts";

export function General() {
  const settings = useSettings();
  const today = useToday();
  const zoneOptions = useMemo(() => zones(settings?.timezone ?? "UTC"), [settings?.timezone]);
  if (!settings) return <RowsSkeleton rows={4} label="Loading settings" />;

  return (
    <Rows>
      <Row
        name="Time zone"
        about="When your day starts and ends"
        end={
          <InlineSelect
            id="set-timezone"
            label="Time zone"
            value={settings.timezone}
            options={zoneOptions}
            onChange={(timezone) => updateSettings({ timezone })}
          />
        }
      />
      <Row
        name="The week starts on"
        end={
          <SegmentedControl
            label="The week starts on"
            size="sm"
            fit="content"
            value={String(settings.week_start) as "0" | "1"}
            onChange={(v) => updateSettings({ week_start: v === "0" ? 0 : 1 })}
            options={[
              { value: "1", label: "Mon" },
              { value: "0", label: "Sun" },
            ]}
          />
        }
      />
      <Row
        htmlFor="set-birthdate"
        name="Birthdate"
        about="For the Life bar"
        end={
          <input
            autoComplete="off"
            id="set-birthdate"
            type="date"
            max={today}
            value={settings.birthdate ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "") updateSettings({ birthdate: null });
              else if (isDateStr(v) && v <= today) updateSettings({ birthdate: v });
            }}
            className={rowInput}
          />
        }
      />
      <Row
        htmlFor="set-lifespan"
        name="Expected lifespan"
        about="In years"
        end={
          <input
            autoComplete="off"
            enterKeyHint="done"
            id="set-lifespan"
            type="number"
            inputMode="numeric"
            min={1}
            max={150}
            defaultValue={settings.lifespan_years}
            key={settings.lifespan_years}
            onBlur={(e) => {
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n >= 1 && n <= 150 && n !== settings.lifespan_years)
                updateSettings({ lifespan_years: n });
              else e.target.value = String(settings.lifespan_years);
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={`${rowInput} w-20 tnum [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
          />
        }
      />
    </Rows>
  );
}
