export interface Zone {
  value: string;
  label: string;
  /** The city alone: what a closed control shows. */
  short: string;
}

export function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * City first ("Los Angeles · America"): in a narrow row the end of the label is what gets cut
 * off, and the city is the part that tells two zones apart.
 */
function labelOf(zone: string): string {
  const parts = zone.replace(/_/g, " ").split("/");
  const city = parts.pop() ?? zone;
  return parts.length ? `${city} · ${parts.join(" / ")}` : city;
}

/** Every time zone there is, with the `current` one among them. */
export function zones(current: string): Zone[] {
  const supported = (): string[] => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return [];
    }
  };
  return [...new Set(["UTC", current, ...supported()])].sort().map((value) => ({
    value,
    label: labelOf(value),
    short: value.replace(/_/g, " ").split("/").pop() ?? value,
  }));
}
