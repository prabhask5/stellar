"use client";

import { SAVE_BATTERY } from "@/components/universe/universe-bridge";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/lib/client/data/hooks";
import { updateSettings } from "@/lib/client/data/settings";
import { useLocalPref } from "@/lib/client/prefs";
import { Section } from "./parts";

const CHOICES = [
  ["sky_neighbours", "Neighbouring galaxies"],
  ["sky_remote", "Play what happens on other devices"],
  ["sky_aside", "Step aside for the great events"],
] as const;

/** What the sky shows. The first three are for every device, the last for this one. */
export function SkySection() {
  const settings = useSettings();
  const [saving, setSaving] = useLocalPref<"1" | "0">(SAVE_BATTERY, "0");
  const row = (label: string, on: boolean, change: (on: boolean) => void, note?: string) => (
    <li key={label} className="sp-row flex min-h-[60px] items-center gap-1.5 pl-4 pr-[18px]">
      <span className="min-w-0 flex-1 text-fg" title={note}>
        {label}
      </span>
      <Switch label={label} checked={on} onChange={change} />
    </li>
  );
  return (
    <Section id="sky" title="The sky">
      <div className="glass wash-gold rounded-card px-2 py-2">
        <ul className="sp-ink sp-lines" data-testid="sky-settings">
          {CHOICES.map(([key, label]) =>
            row(label, settings?.[key] ?? true, (on) => updateSettings({ [key]: on })),
          )}
          {row(
            "Save battery",
            saving === "1",
            (on) => setSaving(on ? "1" : "0"),
            "Draws the lightest sky, on this device only.",
          )}
        </ul>
      </div>
    </Section>
  );
}
