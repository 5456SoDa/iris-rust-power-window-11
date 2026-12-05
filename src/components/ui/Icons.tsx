import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & {
  size?: number;
};

function baseProps(size: number, props: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.65,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...props,
  };
}

export function IrisMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="32" height="32" rx="8" fill="url(#irisMarkGrad)" />
      <circle cx="16" cy="16" r="9.25" stroke="white" strokeWidth="1.5" strokeOpacity="0.88" />
      <circle cx="16" cy="16" r="5.2" fill="white" fillOpacity="0.22" stroke="white" strokeWidth="1.25" />
      <circle cx="16" cy="16" r="2.1" fill="#0F0D24" />
      <circle cx="14.3" cy="14.2" r="0.85" fill="white" />
      <defs>
        <linearGradient id="irisMarkGrad" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7A70FF" />
          <stop offset="0.58" stopColor="#4C3FE0" />
          <stop offset="1" stopColor="#271C7A" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function IconLibrary({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </svg>
  );
}

export function IconList({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M8 6.5h12.5" />
      <path d="M8 12h12.5" />
      <path d="M8 17.5h12.5" />
      <circle cx="4" cy="6.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="17.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconDisplay({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="2.75" y="4" width="18.5" height="12.5" rx="2" />
      <path d="M8.5 20h7" />
      <path d="M12 16.5V20" />
    </svg>
  );
}

export function IconPlaylist({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M4 6h11" />
      <path d="M4 11h11" />
      <path d="M4 16h7" />
      <path d="M15.5 14.5l4.5 2.75-4.5 2.75v-5.5z" />
    </svg>
  );
}

export function IconLink({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M10 13.5a4.5 4.5 0 0 0 6.36 0l2.12-2.12a4.5 4.5 0 0 0-6.36-6.36L10.8 6.34" />
      <path d="M14 10.5a4.5 4.5 0 0 0-6.36 0L5.52 12.6a4.5 4.5 0 0 0 6.36 6.36l1.32-1.32" />
    </svg>
  );
}

export function IconSliders({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M4 6.5h9.5" />
      <path d="M17.5 6.5H20" />
      <circle cx="15.5" cy="6.5" r="2" />
      <path d="M4 12h3.5" />
      <path d="M11.5 12H20" />
      <circle cx="9.5" cy="12" r="2" />
      <path d="M4 17.5h11.5" />
      <path d="M19.5 17.5H20" />
      <circle cx="17.5" cy="17.5" r="2" />
    </svg>
  );
}

export function IconPlay({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M6.5 5.25l11.5 6.75-11.5 6.75V5.25z" fill="currentColor" />
    </svg>
  );
}

export function IconPause({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconSkipNext({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M5 5.5l8.5 6.5L5 18.5v-13z" fill="currentColor" />
      <path d="M18 5.5v13" strokeWidth="2" />
    </svg>
  );
}

export function IconStop({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="5.5" y="5.5" width="13" height="13" rx="2" />
    </svg>
  );
}

export function IconFolder({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M3.5 6.5a2 2 0 0 1 2-2h4.2l1.8 2H18.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11z" />
    </svg>
  );
}

export function IconFolderUp({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M3.5 6.5a2 2 0 0 1 2-2h4l1.8 2H18.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11z" />
      <path d="M12 16v-5.5" />
      <path d="M9.5 13l2.5-2.5L14.5 13" />
    </svg>
  );
}

export function IconImage({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="8.75" cy="9.5" r="1.5" />
      <path d="M20.5 15.5l-4.75-4.5a1.5 1.5 0 0 0-2.1 0L6.5 18" />
    </svg>
  );
}

export function IconVideo({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3" y="5.5" width="13.5" height="13" rx="2" />
      <path d="M16.5 10l4.5-2.75v9.5L16.5 14v-4z" />
    </svg>
  );
}

export function IconLayers({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M12 3.5l9 4.75-9 4.75-9-4.75 9-4.75z" />
      <path d="M3 12.25l9 4.75 9-4.75" />
      <path d="M3 16.25l9 4.75 9-4.75" />
    </svg>
  );
}

export function IconPackage({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M12 3.25l8 4.5v8.5l-8 4.5-8-4.5v-8.5l8-4.5z" />
      <path d="M12 12.25l8-4.5" />
      <path d="M12 12.25v8.5" />
      <path d="M12 12.25l-8-4.5" />
    </svg>
  );
}

export function IconSearch({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <circle cx="11" cy="11" r="6.75" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

export function IconStar({ size = 16, filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <svg {...baseProps(size, props)}>
      <path
        d="M12 3.75l2.48 5.02 5.54.8-4.01 3.91.95 5.52L12 16.39 7.04 19l.95-5.52-4.01-3.91 5.54-.8L12 3.75z"
        fill={filled ? "currentColor" : "none"}
      />
    </svg>
  );
}

export function IconCheck({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M5 12.5l4.5 4.5 9.5-9.5" />
    </svg>
  );
}

export function IconClose({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  );
}

export function IconRefresh({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M20 11a8 8 0 0 0-14.6-4.4L4 8.5" />
      <path d="M4 4.5v4h4" />
      <path d="M4 13a8 8 0 0 0 14.6 4.4L20 15.5" />
      <path d="M20 19.5v-4h-4" />
    </svg>
  );
}

export function IconVolume({ size = 16, muted = false, ...props }: IconProps & { muted?: boolean }) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M4.5 9.5h3.5l4.5-4v13l-4.5-4H4.5v-5z" />
      {muted ? (
        <>
          <path d="M16 9.5l4 5" />
          <path d="M20 9.5l-4 5" />
        </>
      ) : (
        <>
          <path d="M16 9a4.2 4.2 0 0 1 0 6" />
          <path d="M18.75 6.5a7.8 7.8 0 0 1 0 11" />
        </>
      )}
    </svg>
  );
}

export function IconUpload({ size = 20, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M12 15.5V4.5" />
      <path d="M7.5 9l4.5-4.5L16.5 9" />
      <path d="M4 15.5v2.75A1.75 1.75 0 0 0 5.75 20h12.5A1.75 1.75 0 0 0 20 18.25V15.5" />
    </svg>
  );
}

export function IconSun({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.75v2" />
      <path d="M12 19.25v2" />
      <path d="M4.75 4.75l1.4 1.4" />
      <path d="M17.85 17.85l1.4 1.4" />
      <path d="M2.75 12h2" />
      <path d="M19.25 12h2" />
      <path d="M4.75 19.25l1.4-1.4" />
      <path d="M17.85 6.15l1.4-1.4" />
    </svg>
  );
}

export function IconMoon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5z" />
    </svg>
  );
}

export function IconChevronLeft({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

export function IconChevronRight({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function IconChevronUp({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M6 15l6-6 6 6" />
    </svg>
  );
}

export function IconChevronDown({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function IconMenu({ size = 18, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  );
}

export function IconCopy({ size = 15, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4.75A1.75 1.75 0 0 1 3 13.25V4.75A1.75 1.75 0 0 1 4.75 3h8.5A1.75 1.75 0 0 1 15 4.75V5" />
    </svg>
  );
}

export function IconTrash({ size = 15, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M4.5 6.5h15" />
      <path d="M9.5 6.5V4.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
      <path d="M6.5 6.5l.8 12.2a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3l.8-12.2" />
    </svg>
  );
}

export function IconPlus({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

export function IconKeyboard({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="2.75" y="5.5" width="18.5" height="13" rx="2" />
      <path d="M6.5 9.5h1" />
      <path d="M10 9.5h1" />
      <path d="M13.5 9.5h1" />
      <path d="M17 9.5h.5" />
      <path d="M7.5 14.5h9" />
    </svg>
  );
}

export function IconAlert({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4.5" />
      <circle cx="12" cy="15.75" r="0.85" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCheckCircle({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.25l2.5 2.5 4.75-5" />
    </svg>
  );
}

export function IconShuffle({ size = 15, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M16 4.5h4v4" />
      <path d="M4 18.5l5.2-5.2" />
      <path d="M14.5 9.5L20 4.5" />
      <path d="M16 15.5h4v4" />
      <path d="M4 5.5l16 14" />
    </svg>
  );
}

export function IconCpu({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="1.75" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="0.75" />
      <path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3" />
    </svg>
  );
}

export function IconSlideshow({ size = 16, ...props }: IconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3" y="4.5" width="14" height="10.5" rx="1.75" />
      <path d="M7 18.5h11.25A1.75 1.75 0 0 0 20 16.75V8" />
    </svg>
  );
}

export function IconKind({ kind, size = 16 }: { kind: string; size?: number }) {
  switch (kind) {
    case "directory":
      return <IconFolder size={size} />;
    case "video":
      return <IconVideo size={size} />;
    case "image":
      return <IconImage size={size} />;
    case "package":
      return <IconPackage size={size} />;
    case "scene":
    case "scene_directory":
      return <IconLayers size={size} />;
    default:
      return <IconImage size={size} />;
  }
}
