import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function base(size = 18, props: IconProps = {}): SVGProps<SVGSVGElement> {
  const { size: _size, ...rest } = props
  void _size
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...rest,
  }
}

export function IconBrandKnight(props: IconProps) {
  return (
    <svg {...base(props.size ?? 20, props)} fill="currentColor" stroke="none">
      <path d="M18.5 19.5v2h-13v-2l1.8-1.4c.5-2.6 1.2-5 2.4-6.9-.7.1-1.6.6-2.2 1.2-.5.5-1.3.4-1.7-.2-.7-1-.6-2.5.2-3.4l2.2-2.6c.4-.5.6-1.1.5-1.8-.1-.8.7-1.4 1.4-1.1l1.6.7c.7-1.1 2-1.8 3.3-1.6.4 0 .6.4.4.8l-.6 1.3c2.4 1.1 3.7 3.7 3.7 6.8 0 2.7-.8 5.2-1.9 7.2l1.9 1.6zm-6.1-11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z" />
    </svg>
  )
}

export function IconDashboard(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </svg>
  )
}

export function IconPlay(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="m10 8.5 5.5 3.5-5.5 3.5V8.5z" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconReview(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M3 12h4l3-7 4 14 3-7h4" />
    </svg>
  )
}

export function IconPuzzle(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M14.5 3.5a2 2 0 1 0-4 0V5H7a2 2 0 0 0-2 2v3.5h1.5a2 2 0 1 1 0 4H5V18a2 2 0 0 0 2 2h3.5v-1.5a2 2 0 1 1 4 0V20H18a2 2 0 0 0 2-2v-3.5h-1.5a2 2 0 1 1 0-4H20V7a2 2 0 0 0-2-2h-3.5V3.5z" />
    </svg>
  )
}

export function IconBook(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  )
}

export function IconHistory(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

export function IconSettings(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

export function IconFlip(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M7 16V4m0 0L3 8m4-4 4 4" />
      <path d="M17 8v12m0 0 4-4m-4 4-4-4" />
    </svg>
  )
}

export function IconUndo(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M9 14 4 9l5-5" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
  )
}

export function IconHint(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      <path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z" />
    </svg>
  )
}

export function IconVolume(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M19 5a10 10 0 0 1 0 14" />
    </svg>
  )
}

export function IconVolumeOff(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      <path d="m22 9-6 6" />
      <path d="m16 9 6 6" />
    </svg>
  )
}

export function IconSun(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2m-7.07-14.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2m-14.07 7.07 1.41-1.41m11.32-11.32 1.41-1.41" />
    </svg>
  )
}

export function IconMoon(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  )
}

export function IconFlag(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
      <path d="M4 22v-7" />
    </svg>
  )
}

export function IconRefresh(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M21 12a9 9 0 0 1-15.4 6.4L3 16" />
      <path d="M3 12a9 9 0 0 1 15.4-6.4L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M3 21v-5h5" />
    </svg>
  )
}

export function IconChevronLeft(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="m15 18-6-6 6-6" />
    </svg>
  )
}

export function IconChevronRight(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  )
}

export function IconFirst(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="m18 17-5-5 5-5" />
      <path d="m11 17-5-5 5-5" />
    </svg>
  )
}

export function IconLast(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="m6 17 5-5-5-5" />
      <path d="m13 17 5-5-5-5" />
    </svg>
  )
}

export function IconPlus(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

export function IconTrash(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  )
}

export function IconDownload(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </svg>
  )
}

export function IconCopy(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

export function IconSparkles(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z" />
    </svg>
  )
}

export function IconMenu(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  )
}

export function IconX(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

export function IconCheck(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="m20 6-11 11-5-5" />
    </svg>
  )
}

export function IconSearch(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.35-4.35" />
    </svg>
  )
}

export function IconClock(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

export function IconUser(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  )
}

export function IconLogOut(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  )
}

export function IconMail(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  )
}

export function IconLock(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  )
}

export function IconEye(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export function IconEyeOff(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  )
}

export function IconPanelLeft(props: IconProps) {
  return (
    <svg {...base(props.size, props)}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18" />
    </svg>
  )
}
