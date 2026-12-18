// One thin-line icon set (lucide), one stroke width, one default size. Same names as before, so callers don't change.
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Briefcase,
  Bell,
  CalendarDays,
  Download,
  ChartColumn,
  Check,
  ChevronDown,
  Clock,
  Code,
  Ellipsis,
  Eye,
  FileText,
  GitBranch,
  Inbox,
  List,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  House,
  Navigation,
  Network,
  Phone,
  Play,
  RotateCcw,
  Settings,
  Shield,
  ShieldCheck,
  SquareTerminal,
  Sun,
  TriangleAlert,
  User,
  UserPlus,
  Users,
  Wallet,
  X,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

const base = (I: LucideIcon) => {
  const C = ({ className, ...p }: LucideProps) => <I aria-hidden strokeWidth={1.5} className={className ?? "h-4 w-4 shrink-0"} {...p} />;
  C.displayName = I.displayName;
  return C;
};

export const IconUser = base(User);
export const IconTeam = base(Users);
export const IconBriefcase = base(Briefcase);
export const IconShield = base(ShieldCheck);
export const IconBell = base(Bell);
export const IconChevron = base(ChevronDown);
export const IconCheck = base(Check);
export const IconX = base(X);
/** Agents (formerly a sparkle): a small network, no "magic". */
export const IconSpark = base(Network);
export const IconClock = base(Clock);
export const IconReset = base(RotateCcw);
export const IconPlay = base(Play);
export const IconInbox = base(Inbox);
export const IconMenu = base(Menu);

const ICONS: Record<string, LucideIcon> = {
  calendar: CalendarDays,
  doc: FileText,
  chat: MessageSquare,
  mic: Mic,
  pin: MapPin,
  wallet: Wallet,
  check: Check,
  spark: Network,
  alert: TriangleAlert,
  user: User,
  "user-plus": UserPlus,
  team: Users,
  briefcase: Briefcase,
  shield: Shield,
  book: BookOpen,
  chart: ChartColumn,
  list: List,
  settings: Settings,
  terminal: SquareTerminal,
  code: Code,
  swap: ArrowLeftRight,
  exit: LogOut,
  more: Ellipsis,
  arrow: ArrowRight,
  clock: Clock,
  flow: GitBranch,
  lock: Lock,
  phone: Phone,
  eye: Eye,
  inbox: Inbox,
  menu: Menu,
  navigation: Navigation,
  bell: Bell,
  sun: Sun,
  home: House,
  moon: Moon,
  download: Download,
};

export function Icon({ name, className, ...p }: { name: string } & LucideProps) {
  const I = ICONS[name] ?? Ellipsis;
  return <I aria-hidden strokeWidth={1.5} className={className ?? "h-4 w-4 shrink-0"} {...p} />;
}
