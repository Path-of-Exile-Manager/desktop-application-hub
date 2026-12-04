import { useEffect, useState, type ReactNode } from "react";
import { KeyRound, LogIn, PlugZap, RefreshCw, ServerOff, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button, Card, CardSection, cx, EmptyState, Input, Page, StatusBadge } from "@/design-system";
import { useAccount } from "@/app/account";
import { useShell } from "@/app/store";
import { RoleBadge } from "@/modules/profile/RoleBadge";
import { checkAdminConnection, hasPermission, useAdminConnection, type AdminConnection } from "./connection";
import { ADMIN_SECTIONS } from "./sections";
import { isAllowedAdminUrl, useAdminSettings } from "./store";

/**
 * «Админка» (shared/docs/admin-in-app.md): api-admin, который админ поднимает сам, с токеном приложения.
 * Сверху — адрес и проверка связи; слева — разделы по правам роли, справа — открытый раздел.
 */
export function AdminPage() {
  const url = useAdminSettings((s) => s.url);
  const setUrl = useAdminSettings((s) => s.setUrl);
  const section = useAdminSettings((s) => s.section);
  const setSection = useAdminSettings((s) => s.setSection);
  const connection = useAdminConnection((s) => s.connection);
  const signedIn = useAccount((a) => a.status?.state === "signedIn");
  const [draft, setDraft] = useState(url);
  const valid = isAllowedAdminUrl(draft);

  useEffect(() => {
    if (signedIn) void checkAdminConnection();
  }, [url, signedIn]);

  const apply = () => {
    if (!valid) return;
    if (draft.trim().replace(/\/+$/, "") === url) void checkAdminConnection();
    else setUrl(draft);
  };

  const sections = ADMIN_SECTIONS.filter((s) => hasPermission(connection, s.permission));
  const active = sections.find((s) => s.id === section) ?? sections[0];
  const Active = active?.component;

  return (
    <Page title="Админка" subtitle="api-admin на вашем компьютере или по https · вход — аккаунт приложения">
      <Card>
        <CardSection className="flex flex-wrap items-center gap-3">
          <label className="text-label text-text-secondary" htmlFor="admin-url">
            Адрес api-admin
          </label>
          <Input
            id="admin-url"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && apply()}
            className={cx("w-80 font-mono", !valid && "border-status-danger-border")}
            spellCheck={false}
          />
          <Button icon={RefreshCw} disabled={!valid || !signedIn || connection.state === "checking"} onClick={apply}>
            Проверить
          </Button>
          <ConnectionBadge connection={connection} />
          {!valid && <span className="text-label text-status-danger-fg">Только http://127.0.0.1, http://localhost или https://</span>}
        </CardSection>
      </Card>

      {!signedIn ? (
        <Blocked icon={LogIn} title="Войдите в аккаунт">
          Админка работает с тем же входом, что и приложение. Войдите через Discord в профиле.
        </Blocked>
      ) : connection.state !== "ok" ? (
        <ConnectionHelp connection={connection} url={url} />
      ) : (
        <div className="flex min-h-0 flex-1 items-start gap-4">
          <nav aria-label="Разделы админки" className="sticky top-0 flex w-52 shrink-0 flex-col gap-0.5">
            {sections.map((s) => {
              const Icon = s.icon;
              const isActive = s.id === active?.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setSection(s.id)}
                  className={cx(
                    "flex h-row-height items-center gap-2.5 rounded-md px-3 text-left text-body transition-colors",
                    isActive ? "bg-bg-selected font-semibold text-text-primary" : "text-icon-strong hover:bg-bg-hover hover:text-text-primary",
                  )}
                >
                  <Icon aria-hidden size={18} className={cx("shrink-0", isActive ? "text-icon-accent" : "text-icon-default")} />
                  <span className="truncate">{s.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="flex min-w-0 flex-1 flex-col gap-4">{Active ? <Active key={active.id} /> : null}</div>
        </div>
      )}
    </Page>
  );
}

function ConnectionBadge({ connection }: { connection: AdminConnection }) {
  switch (connection.state) {
    case "idle":
      return null;
    case "checking":
      return <StatusBadge status="info">проверяем…</StatusBadge>;
    case "ok":
      return (
        <span className="flex items-center gap-2">
          <StatusBadge status="success">на связи · {connection.ms} мс</StatusBadge>
          <RoleBadge role={connection.me.role} />
        </span>
      );
    case "offline":
      return <StatusBadge status="danger">нет связи</StatusBadge>;
    case "unauthorized":
      return <StatusBadge status="warning">вход не принят</StatusBadge>;
    case "forbidden":
      return <StatusBadge status="warning">нет прав</StatusBadge>;
    case "error":
      return <StatusBadge status="danger">ошибка</StatusBadge>;
  }
}

function Blocked({ icon, title, children, action }: { icon: typeof LogIn; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="flex-1">
      <EmptyState icon={icon} title={title} action={action}>
        {children}
      </EmptyState>
    </Card>
  );
}

function ConnectionHelp({ connection, url }: { connection: AdminConnection; url: string }) {
  const openModule = useShell((s) => s.openModule);
  const retry = (
    <Button icon={RefreshCw} onClick={() => void checkAdminConnection()}>
      Проверить снова
    </Button>
  );
  switch (connection.state) {
    case "idle":
    case "checking":
      return <Blocked icon={PlugZap} title="Подключаемся к api-admin…">{url}</Blocked>;
    case "offline":
      return (
        <Blocked icon={ServerOff} title="api-admin не отвечает" action={retry}>
          По адресу {url} никто не ответил. Запустите api-admin — например, <code className="font-mono text-label">pnpm --filter @poe-manager/api-admin run start:dev</code> — и
          проверьте снова.
        </Blocked>
      );
    case "unauthorized":
      return (
        <Blocked icon={KeyRound} title="api-admin не принял вход" action={retry}>
          У api-admin должен быть открытый ключ (<code className="font-mono text-label">AUTH_JWT_PUBLIC_KEY</code>) того сервера, куда вошло приложение, и та же база.
          {connection.message && <span className="mt-2 block text-label">{connection.message}</span>}
        </Blocked>
      );
    case "forbidden":
      return (
        <Blocked
          icon={ShieldAlert}
          title="Нет прав на админку"
          action={
            <Button icon={ShieldCheck} onClick={() => openModule("profile")}>
              Открыть профиль
            </Button>
          }
        >
          У вашего аккаунта нет роли администратора в базе, к которой подключён этот api-admin.
        </Blocked>
      );
    case "error":
      return (
        <Blocked icon={ServerOff} title="api-admin ответил ошибкой" action={retry}>
          {connection.message}
        </Blocked>
      );
    case "ok":
      return null;
  }
}
