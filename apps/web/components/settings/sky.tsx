"use client";

import { SAVE_BATTERY } from "@/components/universe/universe-bridge";
import { CheckIcon } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/lib/client/data/hooks";
import { updateSettings } from "@/lib/client/data/settings";
import { useLocalPref } from "@/lib/client/prefs";
import { Heading, Note, Row, Rows } from "./parts";

const CHOICES = [
  ["sky_neighbours", "Neighbouring galaxies", "Andromeda and the others, far behind"],
  [
    "sky_remote",
    "Play what happens on other devices",
    "Out of the star of the device it was done on",
  ],
  ["sky_aside", "Step aside for the great events", "A reached goal has the screen to itself"],
] as const;

/** The stored values are older than their labels: `cinematic` is High, `minimal` is Low. */
const TIERS = [
  ["auto", "Auto", "The best for this device, and a lighter one next time if it struggles."],
  ["cinematic", "High", "The full galaxy: the most stars, the sharpest picture, and glow."],
  ["balanced", "Balanced", "Fewer stars and pixels, glow kept. Easier on older devices."],
  ["minimal", "Low", "The fewest stars and no glow. The lightest on battery."],
] as const;

/** What the sky shows. The galaxy behind the page is the preview: it changes as one chooses. */
export function Sky() {
  const settings = useSettings();
  const [saving, setSaving] = useLocalPref<"1" | "0">(SAVE_BATTERY, "0");
  return (
    <>
      <div data-testid="sky-settings">
        <Rows>
          {CHOICES.map(([key, name, about]) => (
            <Row
              key={key}
              name={name}
              about={about}
              htmlFor={key}
              end={
                <Switch
                  id={key}
                  label={name}
                  checked={settings?.[key] ?? true}
                  disabled={!settings}
                  onChange={(on) => updateSettings({ [key]: on })}
                />
              }
            />
          ))}
          <Row
            name="Save battery"
            about="Draws the lightest sky, on this device only"
            htmlFor="save-battery"
            end={
              <Switch
                id="save-battery"
                label="Save battery"
                checked={saving === "1"}
                onChange={(on) => setSaving(on ? "1" : "0")}
              />
            }
          />
        </Rows>
      </div>
      <Heading id="how-richly">How richly it is drawn</Heading>
      <div role="radiogroup" aria-labelledby="how-richly">
        <Rows>
          {TIERS.map(([value, name, about]) => {
            const chosen = settings?.quality_tier === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={chosen}
                aria-label={name}
                onClick={() => updateSettings({ quality_tier: value })}
                className="flex min-h-[62px] w-full items-center gap-3 py-[11px] text-left active:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-[16px] font-semibold leading-[21px] ${chosen ? "text-accent" : "text-fg"}`}
                  >
                    {name}
                  </span>
                  <span className="mt-px block text-[13.5px] leading-[18px] text-fg-2">
                    {about}
                  </span>
                </span>
                {chosen && (
                  <CheckIcon size={20} strokeWidth={2.4} className="shrink-0 text-accent" />
                )}
              </button>
            );
          })}
        </Rows>
      </div>
      <Note>The sky behind this page changes as you choose.</Note>
    </>
  );
}
