import { BadgeCheck, Crown, ShieldCheck, type LucideIcon } from "lucide-react";
import { cx, Tooltip } from "@/design-system";

// Значки ролей аккаунта: яркие, с иконкой и свечением — должны выделяться (решение пользователя 04.12.2026).
// Цвета — токены color.role.* (tokens.json). У обычного пользователя (USER) значка нет.

type RoleLook = { label: string; hint: string; icon: LucideIcon; className: string; glow: string; filled: boolean };

const ROLES: Record<string, RoleLook> = {
  OWNER: {
    label: "Владелец",
    hint: "Владелец poe-manager: все права, назначает админов",
    icon: Crown,
    className: "border-role-owner-border bg-role-owner-bg text-role-owner-fg",
    glow: "var(--color-role-owner-glow)",
    filled: true,
  },
  ADMIN: {
    label: "Админ",
    hint: "Администратор: лиги и цены, пользователи, релизы, модерация",
    icon: ShieldCheck,
    className: "border-role-admin-border bg-role-admin-bg text-role-admin-fg",
    glow: "var(--color-role-admin-glow)",
    filled: false,
  },
  TRUSTED: {
    label: "Доверенный",
    hint: "Доверенный пользователь: отслеживание цен билдов",
    icon: BadgeCheck,
    className: "border-role-trusted-border bg-role-trusted-bg text-role-trusted-fg",
    glow: "var(--color-role-trusted-glow)",
    filled: false,
  },
};

/** Значок роли рядом с ником; `null` — роли без значка. */
export function RoleBadge({ role }: { role: string | null | undefined }) {
  const look = role ? ROLES[role] : undefined;
  if (!look) return null;
  const Icon = look.icon;
  return (
    <Tooltip content={look.hint}>
      <span
        className={cx("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-label font-bold tracking-caps uppercase", look.className)}
        style={{ boxShadow: `0 0 14px ${look.glow}, inset 0 0 10px ${look.glow}` }}
      >
        <Icon aria-hidden className="size-3.5" fill={look.filled ? "currentColor" : "none"} />
        {look.label}
      </span>
    </Tooltip>
  );
}
