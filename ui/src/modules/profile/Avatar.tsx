import { UserRound } from "lucide-react";
import { cx } from "@/design-system";
import type { SyncTone } from "./profile";

const SIZE = {
  sm: { box: "size-7", text: "text-label", icon: "size-4", dot: "size-2.5 ring-2" },
  lg: { box: "size-16", text: "text-title", icon: "size-7", dot: "size-3.5 ring-3" },
} as const;

const DOT: Record<SyncTone, string> = {
  success: "bg-status-success-fg",
  warning: "bg-status-warning-fg",
  busy: "bg-icon-accent animate-pulse",
};

/** Аватар Discord; без картинки — первая буква ника, у гостя — силуэт. Точка — состояние синхронизации. */
export function Avatar({ url, name, size, dot }: { url?: string | null; name?: string | null; size: keyof typeof SIZE; dot?: SyncTone | null }) {
  const s = SIZE[size];
  const letter = name?.trim().slice(0, 1).toUpperCase();
  return (
    <span className={cx("relative inline-flex shrink-0", s.box)}>
      {url ? (
        <img src={url} alt="" className={cx("rounded-full border border-border-default bg-bg-app object-cover", s.box)} />
      ) : (
        <span aria-hidden className={cx("flex items-center justify-center rounded-full border border-border-default bg-bg-app text-text-secondary", s.box, s.text)}>
          {letter || <UserRound className={s.icon} />}
        </span>
      )}
      {dot && <span aria-hidden className={cx("absolute right-0 bottom-0 rounded-full ring-bg-surface", s.dot, DOT[dot])} />}
    </span>
  );
}
