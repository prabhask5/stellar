import type { ReactNode, SVGProps } from "react";

/**
 * One line-icon set: 24px grid, 1.8 stroke, round caps and joins, currentColor.
 * Emoji are never used as interface icons; they only identify user lists and routines.
 */
export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  size?: number;
  strokeWidth?: number;
}

function make(name: string, paths: ReactNode) {
  function Icon({ size = 24, strokeWidth = 1.8, ...rest }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        data-icon={name.toLowerCase()}
        {...rest}
      >
        {paths}
      </svg>
    );
  }
  Icon.displayName = `${name}Icon`;
  return Icon;
}

// Navigation
export const UniverseIcon = make(
  "Universe",
  <>
    <path d="M11 3.5c.5 4.2 2.3 6 6.5 6.5-4.2.5-6 2.3-6.5 6.5-.5-4.2-2.3-6-6.5-6.5 4.2-.5 6-2.3 6.5-6.5Z" />
    <path d="M18.5 15.5c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5Z" />
  </>,
);
export const TasksIcon = make(
  "Tasks",
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m8.5 12.3 2.4 2.4 4.6-5" />
  </>,
);
export const GoalsIcon = make(
  "Goals",
  <>
    <path d="M6 21V4" />
    <path d="M6 4.5h11.5l-2.3 3.75 2.3 3.75H6" />
  </>,
);
export const RoutinesIcon = make(
  "Routines",
  <>
    <circle cx="12" cy="12" r="3.6" />
    {/* The tilt has an element of its own, so the ring can go round in its plane (nebula.css). */}
    <g transform="rotate(-20 12 12)">
      <ellipse cx="12" cy="12" rx="9.5" ry="4.2" />
    </g>
  </>,
);
export const FocusIcon = make(
  "Focus",
  <>
    <circle cx="12" cy="13.5" r="7.5" />
    <path d="M12 9.5v4l2.5 1.5" />
    <path d="M9.5 2.75h5" />
  </>,
);
export const GearIcon = make(
  "Gear",
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
  </>,
);

// Actions
export const PlusIcon = make("Plus", <path d="M12 5v14M5 12h14" />);
export const CheckIcon = make("Check", <path d="m5 12.5 4.5 4.5L19 7" />);
export const XIcon = make("X", <path d="M6 6l12 12M18 6 6 18" />);
export const ChevronLeftIcon = make("ChevronLeft", <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />);
export const ChevronRightIcon = make("ChevronRight", <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />);
export const ChevronDownIcon = make("ChevronDown", <path d="m5.5 9.5 6.5 6.5 6.5-6.5" />);
export const SearchIcon = make(
  "Search",
  <>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </>,
);
export const TrashIcon = make(
  "Trash",
  <>
    <path d="M4.5 7h15" />
    <path d="M9.5 7V4.75h5V7" />
    <path d="M6.5 7l.9 12a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-12" />
    <path d="M10 11v5.5M14 11v5.5" />
  </>,
);
export const EditIcon = make(
  "Edit",
  <>
    <path d="M4.5 19.5h4l10.2-10.2a2 2 0 0 0-2.8-2.8L5.7 16.7l-1.2 2.8Z" />
    <path d="m14.5 8 2.5 2.5" />
  </>,
);
export const CopyIcon = make(
  "Copy",
  <>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
    <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
  </>,
);
export const DragIcon = make(
  "Drag",
  <>
    <circle cx="9" cy="6.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="6.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="9" cy="12" r="1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="12" r="1" fill="currentColor" stroke="none" />
    <circle cx="9" cy="17.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="17.5" r="1" fill="currentColor" stroke="none" />
  </>,
);

// Objects
export const CalendarIcon = make(
  "Calendar",
  <>
    <rect x="4" y="5.5" width="16" height="14.5" rx="3" />
    <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
  </>,
);
export const ClockIcon = make(
  "Clock",
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </>,
);
export const TextIcon = make("Text", <path d="M5 7h14M5 12h14M5 17h8" />);
export const GridIcon = make(
  "Grid",
  <>
    <rect x="4.5" y="4.5" width="6" height="6" rx="1.5" />
    <rect x="13.5" y="4.5" width="6" height="6" rx="1.5" />
    <rect x="4.5" y="13.5" width="6" height="6" rx="1.5" />
    <rect x="13.5" y="13.5" width="6" height="6" rx="1.5" />
  </>,
);
export const BellIcon = make(
  "Bell",
  <>
    <path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 5 2 6.5 2 6.5h-15s2-1.5 2-6.5Z" />
    <path d="M10 19.5a2.1 2.1 0 0 0 4 0" />
  </>,
);
export const DownloadIcon = make(
  "Download",
  <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />,
);
export const UploadIcon = make("Upload", <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14" />);
export const InfoIcon = make(
  "Info",
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5.5" />
    <circle cx="12" cy="7.8" r="0.6" fill="currentColor" />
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

// Timer controls: solid shapes
const solid = (name: string, d: string) =>
  make(name, <path d={d} fill="currentColor" stroke="none" />);
export const PlayIcon = solid(
  "Play",
  "M7.5 4.2v15.6a1.2 1.2 0 0 0 1.8 1l12.4-7.8a1.2 1.2 0 0 0 0-2L9.3 3.2a1.2 1.2 0 0 0-1.8 1z",
);
export const PauseIcon = solid("Pause", "M6.5 4.5h3.6v15H6.5zM13.9 4.5h3.6v15h-3.6z");
export const StopIcon = solid(
  "Stop",
  "M7 5.5h10A1.5 1.5 0 0 1 18.5 7v10a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 17V7A1.5 1.5 0 0 1 7 5.5z",
);
export const SkipIcon = solid("Skip", "M5 5v14l10.5-7zM16.5 5H19v14h-2.5z");
export const FullscreenIcon = make(
  "Fullscreen",
  <path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" />,
);
export const ExitFullscreenIcon = make(
  "ExitFullscreen",
  <path d="M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5" />,
);
/** Somebody, and a key: a passkey. */
export const PasskeyIcon = make(
  "Passkey",
  <>
    <circle cx="9" cy="8" r="4" />
    <path d="M2.5 20c0-4 3-6 6.5-6 1.3 0 2.5.3 3.5.8" />
    <circle cx="17.5" cy="13" r="2.8" />
    <path d="M17.5 15.8V21l1.6-1.3M17.5 18l1.6-1" />
  </>,
);
