import { BellOff, Box, CreditCard, Hand, ListChecks, Reply, Search, ShieldCheck } from "lucide-react";

/* 권한 줄 아이콘 — 참고 앱 connection-glyph-* 이름(명세 23 C-9)에서 가장 가까운 선 아이콘, 24(대입: 72px 그림 → 24dp) */
const GLYPHS = { search: Search, checklist: ListChecks, box: Box, reply: Reply, hand: Hand, card: CreditCard, shield: ShieldCheck, "bell-off": BellOff } as const;
export function ConnectionGlyph({ name, className }: { name: string; className?: string }) {
  const Icon = GLYPHS[name as keyof typeof GLYPHS] ?? ShieldCheck;
  return <Icon className={className} size={24} strokeWidth={1.8} aria-hidden="true" />;
}
