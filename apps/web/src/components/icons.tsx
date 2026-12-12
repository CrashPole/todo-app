import {
  BookMarked,
  BookOpen,
  Briefcase,
  Check,
  Folder,
  GraduationCap,
  Heart,
  Quote,
  Rocket,
  ShoppingBag,
  Sparkles,
  StickyNote,
  Users,
  type LucideIcon,
} from 'lucide-react'

// Icon names used by packages/core (kinds and default categories) → glyphs.
const ICONS: Record<string, LucideIcon> = {
  check: Check,
  spark: Sparkles,
  note: StickyNote,
  book: BookOpen,
  briefcase: Briefcase,
  quote: Quote,
  shelf: BookMarked,
  rocket: Rocket,
  cap: GraduationCap,
  bag: ShoppingBag,
  heart: Heart,
  people: Users,
}

export function NamedIcon({ name, size = 16 }: { name: string | null | undefined; size?: number }) {
  const Icon = (name && ICONS[name]) || Folder
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
}
