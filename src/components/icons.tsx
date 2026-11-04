import type { SVGProps } from 'react'

/**
 * Íconos de trazo (24×24, trazo 1.8) con el mismo estilo del menú lateral.
 * Toman el color del texto (currentColor) y son decorativos salvo que se les
 * dé un nombre accesible.
 */
type IconProps = SVGProps<SVGSVGElement>

function Icon({ children, className = 'w-4 h-4', ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false" className={className} {...props}>
      {children}
    </svg>
  )
}

export function SortIcon(props: IconProps) {
  return <Icon {...props}><path d="M7 5v14M7 19l-3-3M7 19l3-3M13 6h8M13 12h6M13 18h3" /></Icon>
}

export function NoteIcon(props: IconProps) {
  return <Icon {...props}><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></Icon>
}

export function PhoneIcon(props: IconProps) {
  return <Icon {...props}><path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4Z" /></Icon>
}

export function CalendarIcon(props: IconProps) {
  return <Icon {...props}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></Icon>
}

export function ChatIcon(props: IconProps) {
  return <Icon {...props}><path d="M5 18.5 4 21l3.2-1.2A8.5 8.5 0 1 0 5 18.5Z" /><path d="M9 11h.01M12 11h.01M15 11h.01" strokeWidth="2.4" /></Icon>
}

export function TaskIcon(props: IconProps) {
  return <Icon {...props}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="m8 12 2.5 2.5L16 9" /></Icon>
}

export function MailIcon(props: IconProps) {
  return <Icon {...props}><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="m4 7 8 6 8-6" /></Icon>
}

export function SendIcon(props: IconProps) {
  return <Icon {...props}><path d="M4 12 20 4l-4 16-4-7-8-1Z" /><path d="m12 13 8-9" /></Icon>
}

export function FilterIcon(props: IconProps) {
  return <Icon {...props}><path d="M4 6h16M7 12h10M10 18h4" /></Icon>
}

export function BuildingIcon(props: IconProps) {
  return <Icon {...props}><rect x="4" y="9" width="7" height="11" rx="1" /><rect x="13" y="4" width="7" height="16" rx="1" /><path d="M7 12h1M7 15h1M16 8h1M16 11h1M16 14h1" /></Icon>
}

export function UserIcon(props: IconProps) {
  return <Icon {...props}><circle cx="12" cy="8" r="3.2" /><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" /></Icon>
}

export function ClockIcon(props: IconProps) {
  return <Icon {...props}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></Icon>
}

export function MoreIcon(props: IconProps) {
  return <Icon {...props}><path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="2.8" /></Icon>
}

export function PaperclipIcon(props: IconProps) {
  return <Icon {...props}><path d="m20 11.5-7.8 7.8a5 5 0 0 1-7.1-7.1l7.8-7.8a3.3 3.3 0 0 1 4.7 4.7l-7.8 7.8a1.7 1.7 0 0 1-2.4-2.4l7.1-7.1" /></Icon>
}

export function LinkIcon(props: IconProps) {
  return <Icon {...props}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></Icon>
}

export function FileIcon(props: IconProps) {
  return <Icon {...props}><path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" /><path d="M14 3v5h5" /></Icon>
}

export function ImageIcon(props: IconProps) {
  return <Icon {...props}><rect x="4" y="4" width="16" height="16" rx="2" /><circle cx="9" cy="9" r="1.5" /><path d="m20 15-4.5-4.5L6 20" /></Icon>
}

export function SheetIcon(props: IconProps) {
  return <Icon {...props}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 10h16M4 15h16M10 4v16" /></Icon>
}

export function SlidesIcon(props: IconProps) {
  return <Icon {...props}><rect x="3.5" y="5" width="17" height="11" rx="1.5" /><path d="M12 16v4M8.5 20h7" /></Icon>
}

export function ArchiveIcon(props: IconProps) {
  return <Icon {...props}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M12 4v2M12 8v2M12 12v2" /><rect x="10.5" y="14" width="3" height="3" rx="0.5" /></Icon>
}

export function PlusIcon(props: IconProps) {
  return <Icon {...props}><path d="M12 5v14M5 12h14" /></Icon>
}

export function TrashIcon(props: IconProps) {
  return <Icon {...props}><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></Icon>
}

export function ChevronDownIcon(props: IconProps) {
  return <Icon {...props}><path d="m6 9 6 6 6-6" /></Icon>
}

export function ExternalLinkIcon(props: IconProps) {
  return <Icon {...props}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Icon>
}

export function CameraIcon(props: IconProps) {
  return <Icon {...props}><path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="3.5" /></Icon>
}

export function PencilIcon(props: IconProps) {
  return <Icon {...props}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></Icon>
}
