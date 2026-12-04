import { invoke } from "@tauri-apps/api/core";
import { Sparkles, Wrench, type LucideIcon } from "lucide-react";
import { Markdown } from "@/design-system";
import { inTauri } from "./window";

// Описания релизов (markdown с GitHub) — читаемым текстом: «Что нового», «Обновления» в Настройках,
// история изменений, лут-фильтр. Ссылки открываются в браузере через ядро (только https).

export function openLink(url: string) {
  if (inTauri) void invoke("open_link", { url }).catch(() => undefined);
  else window.open(url, "_blank", "noopener");
}

/** Иконка раздела описания по названию; остальные разделы — с акцентной чертой. */
export function releaseSectionIcon(title: string): LucideIcon | null {
  const t = title.toLowerCase();
  if (t.startsWith("исправ")) return Wrench;
  if (t.startsWith("мелоч") || t.startsWith("улучш")) return Sparkles;
  return null;
}

/** Первый заголовок «Что нового» не нужен: это и так сказано рядом. */
export function withoutWhatsNewHeading(notes: string): string {
  return notes.trim().replace(/^#{1,6}\s*что нового\s*\n+/i, "");
}

export function ReleaseNotes({ notes, className }: { notes: string | null; className?: string }) {
  const text = notes ? withoutWhatsNewHeading(notes) : "";
  if (!text) return <p className="text-label text-text-secondary">Описание не добавлено.</p>;
  return <Markdown text={text} onLink={openLink} sectionIcon={releaseSectionIcon} className={className} />;
}
