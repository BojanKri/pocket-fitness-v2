import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Bell,
  CalendarDays,
  CalendarPlus,
  ChartLine,
  ChevronDown,
  ChevronUp,
  CircleStop,
  Pause,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Droplet,
  Ellipsis,
  ExternalLink,
  Dumbbell,
  Eye,
  Footprints,
  EyeOff,
  Globe,
  GripVertical,
  HeartPulse,
  Hourglass,
  House,
  KeyRound,
  Layers,
  Library,
  Link,
  LogOut,
  Mail,
  MessageCircle,
  Moon,
  Pencil,
  Play,
  Plus,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Sun,
  Target,
  Ticket,
  Trash2,
  User,
  UserCheck,
  UserX,
  Users,
  Utensils,
  Video,
  WifiOff,
  X,
  type IconNode,
} from 'lucide';

/** Registar ikonica (lucide, ISC). Samo ove ulaze u bundle. */
const ICONS = {
  today: House,
  training: Dumbbell,
  nutrition: Utensils,
  checkin: ClipboardCheck,
  profile: User,
  calendar: CalendarDays,
  clients: Users,
  library: Library,
  bell: Bell,
  chevron: ChevronRight,
  arrow: ArrowRight,
  plus: Plus,
  close: X,
  check: Check,
  mail: Mail,
  logout: LogOut,
  globe: Globe,
  moon: Moon,
  sun: Sun,
  admin: ShieldCheck,
  link: Link,
  copy: Copy,
  share: Share2,
  key: KeyRound,
  offline: WifiOff,
  trash: Trash2,
  eye: Eye,
  eyeOff: EyeOff,
  clock: Clock,
  ticket: Ticket,
  download: Download,
  userX: UserX,
  userCheck: UserCheck,
  settings: Settings,
  alert: CircleAlert,
  hourglass: Hourglass,
  target: Target,
  health: HeartPulse,
  archive: Archive,
  unarchive: ArchiveRestore,
  more: Ellipsis,
  external: ExternalLink,
  grip: GripVertical,
  superset: Layers,
  edit: Pencil,
  play: Play,
  search: Search,
  comment: MessageCircle,
  video: Video,
  run: Footprints,
  back: ChevronLeft,
  calendarPlus: CalendarPlus,
  trend: ChartLine,
  up: ChevronUp,
  down: ChevronDown,
  stop: CircleStop,
  pause: Pause,
  water: Droplet,
} satisfies Record<string, IconNode>;

export type IconName = keyof typeof ICONS;

const esc = (v: unknown) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function render(node: IconNode, size: number, stroke: number): string {
  const children = node
    .map(([tag, attrs]) => {
      const a = Object.entries(attrs)
        .map(([k, v]) => `${k}="${esc(v)}"`)
        .join(' ');
      return `<${tag} ${a}/>`;
    })
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `${children}</svg>`
  );
}

@Component({
  selector: 'pf-icon',
  template: '',
  host: {
    'aria-hidden': 'true',
    '[innerHTML]': 'svg()',
    '[style.display]': '"inline-flex"',
    '[style.flex]': '"none"',
  },
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(20);
  readonly stroke = input(2);
  private readonly sanitizer = inject(DomSanitizer);
  // Statični podaci iz registra iznad – nema korisničkog unosa.
  protected readonly svg = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(render(ICONS[this.name()], this.size(), this.stroke())),
  );
}
