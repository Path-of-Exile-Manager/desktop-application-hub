import { Loader2, LogIn } from "lucide-react";
import { cx, Tooltip } from "@/design-system";
import { useAccount } from "@/app/account";
import { useSync } from "@/app/sync";
import { Avatar } from "./Avatar";
import { syncSummary } from "./profile";

/**
 * Кнопка аккаунта внизу боковой панели, над «Настройками» (shared/docs/profile.md, раздел 1).
 * В любом состоянии открывает «Профиль»; без входа — профиль гостя с кнопкой входа.
 */
export function AccountNavButton({ collapsed, active, onOpen }: { collapsed: boolean; active: boolean; onOpen: () => void }) {
  const status = useAccount((a) => a.status);
  const sync = useSync((s) => s.status);
  const state = status?.state ?? "signedOut";

  let icon;
  let label: string;
  let caption: string | null = null;
  if (state === "signedIn") {
    const summary = syncSummary(status, sync);
    label = status?.user?.displayName ?? "Аккаунт";
    caption = summary.text;
    icon = <Avatar url={status?.user?.avatarUrl} name={status?.user?.displayName} size="sm" dot={summary.tone} />;
  } else if (state === "signingIn") {
    label = "Ждём вход…";
    icon = <Loader2 aria-hidden size={18} className="shrink-0 animate-spin text-icon-default" />;
  } else {
    label = "Войти";
    icon = <LogIn aria-hidden size={18} className={cx("shrink-0", active ? "text-icon-accent" : "text-icon-default")} />;
  }
  const tall = state === "signedIn" && !collapsed;

  const button = (
    <button
      type="button"
      aria-label={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      onClick={onOpen}
      className={cx(
        "flex items-center gap-2.5 rounded-md text-left whitespace-nowrap transition-colors",
        tall ? "h-12 px-2" : "h-row-height px-3",
        collapsed && "justify-center px-0",
        active ? "bg-bg-selected text-text-primary" : "text-icon-strong hover:bg-bg-hover hover:text-text-primary",
      )}
    >
      {icon}
      {!collapsed && (
        <span className="flex min-w-0 flex-col">
          <span className={cx("truncate text-body", active && "font-semibold")}>{label}</span>
          {caption && <span className="truncate text-caption text-text-secondary">{caption}</span>}
        </span>
      )}
    </button>
  );
  return collapsed ? (
    <Tooltip content={caption ? `${label} · ${caption}` : label} side="right">
      {button}
    </Tooltip>
  ) : (
    button
  );
}
