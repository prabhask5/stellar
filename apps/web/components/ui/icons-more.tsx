import { NUCLEAR_BLADES } from "@stellar/ui-tokens/nuclear";
import { make } from "./icons";

// The icons of single pages: whoever opens another one does not load them.
export const NuclearIcon = make(
  "Nuclear",
  <g fill="currentColor" strokeWidth="1.1">
    <circle cx="12" cy="12" r="1.7" />
    <path d={NUCLEAR_BLADES} />
  </g>,
);

export const CopyIcon = make(
  "Copy",
  <>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
    <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
  </>,
);
export const DownloadIcon = make(
  "Download",
  <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />,
);
export const UploadIcon = make("Upload", <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14" />);
export const BellIcon = make(
  "Bell",
  <>
    <path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 5 2 6.5 2 6.5h-15s2-1.5 2-6.5Z" />
    <path d="M10 19.5a2.1 2.1 0 0 0 4 0" />
  </>,
);
export const SlidersIcon = make(
  "Sliders",
  <>
    <path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9" />
    <circle cx="15" cy="7.5" r="2" />
    <circle cx="9" cy="16.5" r="2" />
  </>,
);
export const FullscreenIcon = make(
  "Fullscreen",
  <path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" />,
);
export const ExitFullscreenIcon = make(
  "ExitFullscreen",
  <path d="M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5" />,
);
export const PasskeyIcon = make(
  "Passkey",
  <>
    <circle cx="9" cy="8" r="4" />
    <path d="M2.5 20c0-4 3-6 6.5-6 1.3 0 2.5.3 3.5.8" />
    <circle cx="17.5" cy="13" r="2.8" />
    <path d="M17.5 15.8V21l1.6-1.3M17.5 18l1.6-1" />
  </>,
);
export const InfoIcon = make(
  "Info",
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5.5" />
    <circle cx="12" cy="7.8" r="0.6" fill="currentColor" />
  </>,
);
