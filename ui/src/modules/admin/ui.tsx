import { useState, type ReactNode } from "react";
import { RefreshCw, type LucideIcon } from "lucide-react";
import { Banner, Button, Dialog, Skeleton, toast, type ButtonVariant } from "@/design-system";
import { runAction } from "./api";

// Общие кусочки разделов админки: заголовок, загрузка, ошибка, подтверждение, даты.

export function SectionHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="text-title-sm font-semibold text-text-primary">{title}</h2>
        {description && <p className="text-label text-text-secondary">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function ReloadButton({ onClick, loading }: { onClick: () => void; loading: boolean }) {
  return (
    <Button variant="ghost" icon={RefreshCw} disabled={loading} onClick={onClick}>
      Обновить
    </Button>
  );
}

/** Ошибка загрузки раздела с «Повторить». */
export function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <Banner status="warning" title="Не загрузилось" actions={<Button onClick={onRetry}>Повторить</Button>}>
      {error}
    </Banner>
  );
}

export function LoadingRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full rounded-md" />
      ))}
    </div>
  );
}

/**
 * Кнопка с подтверждением в диалоге: действие → тост → `onDone` (обычно перезагрузка раздела).
 * Без `confirm` — сразу.
 */
export function ActionButton({
  label,
  icon,
  variant = "secondary",
  confirm,
  action,
  success,
  onDone,
  disabled,
  className,
}: {
  label: string;
  icon?: LucideIcon;
  variant?: ButtonVariant;
  confirm?: { title: string; description?: ReactNode; confirmLabel?: string; danger?: boolean };
  action: () => Promise<unknown>;
  success: string;
  onDone?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const ok = await runAction(action, success, toast);
    setBusy(false);
    setOpen(false);
    if (ok) onDone?.();
  };
  return (
    <>
      <Button variant={variant} icon={icon} disabled={disabled || busy} className={className} onClick={() => (confirm ? setOpen(true) : void run())}>
        {label}
      </Button>
      {confirm && (
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title={confirm.title}
          description={confirm.description}
          footer={
            <>
              <Button onClick={() => setOpen(false)}>Отмена</Button>
              <Button variant={confirm.danger ? "danger-ghost" : "primary"} disabled={busy} onClick={() => void run()}>
                {confirm.confirmLabel ?? label}
              </Button>
            </>
          }
        />
      )}
    </>
  );
}

export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—");

/** «5 мин назад», «3 ч назад», «2 дн назад». */
export function fmtAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const minutes = Math.round((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} ч назад`;
  return `${Math.round(hours / 24)} дн назад`;
}

export const fmtNumber = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("ru-RU"));
