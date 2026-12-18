import { LayoutGrid, Bell, CircleHelp, CreditCard, FileText, Globe, Lock, Megaphone, Palette, Plug, ShieldCheck, SlidersHorizontal, Trash2, User, type LucideIcon } from "lucide-react";
import type { MenuIcon as MenuIconName } from "../../../lib/prefs/settings-menu";

/*
 * 내 설정 줄 아이콘 — 표(lib/prefs/settings-menu.ts)의 이름 → 선 아이콘. 참고 앱 실측: 줄 아이콘 ≈20 선 아이콘(잉크 16~18), 색 #000.
 * 아이콘 모양은 우리 것(공개 아이콘 묶음 lucide) — 참고 앱 그림을 가져오지 않는다.
 */
const ICONS: Record<MenuIconName, LucideIcon> = {
  card: CreditCard, sliders: SlidersHorizontal, consent: Globe, lock: Lock, trash: Trash2, bell: Bell, palette: Palette,
  help: CircleHelp, doc: FileText, shield: ShieldCheck, user: User, plug: Plug, widget: LayoutGrid, megaphone: Megaphone,
};

export function MenuIcon({ name, className }: { name: MenuIconName; className?: string }) {
  const Icon = ICONS[name];
  return <Icon className={className} size={20} strokeWidth={1.75} aria-hidden="true" />;
}
