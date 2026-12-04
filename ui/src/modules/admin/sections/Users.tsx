import { useEffect, useState } from "react";
import { Ban, LockOpen, SearchX, Users } from "lucide-react";
import { Button, Card, EmptyState, SearchInput, Select, StatusBadge, toast } from "@/design-system";
import { Avatar } from "@/modules/profile/Avatar";
import { RoleBadge } from "@/modules/profile/RoleBadge";
import { adminCall, adminGet, path, runAction, useAdminQuery } from "../api";
import { useAdminConnection } from "../connection";
import type { AdminSection } from "../sections";
import { ActionButton, fmtAgo, fmtDate, fmtDateTime, fmtNumber, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Пользователи»: поиск по имени, id или Discord id, фильтр роли, блокировка и смена роли.
// Себя и владельца менять нельзя (api-admin откажет: -800003, -800005) — кнопки у них скрыты.

type Role = "USER" | "TRUSTED" | "ADMIN" | "OWNER";

type User = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  role: Role;
  status: "ACTIVE" | "BLOCKED";
  discordId: string | null;
  activeDevices: number;
  lastSeenAt: string | null;
  createdAt: string;
};

type UserPage = { items: User[]; total: number };

const STEP = 50;
// Больше api-admin за раз не отдаёт.
const MAX = 500;

const ROLE_FILTER = [
  { value: "ALL", label: "Все роли" },
  { value: "USER", label: "Пользователи" },
  { value: "TRUSTED", label: "Доверенные" },
  { value: "ADMIN", label: "Админы" },
  { value: "OWNER", label: "Владелец" },
];

const ROLE_OPTIONS = [
  { value: "USER", label: "Пользователь" },
  { value: "TRUSTED", label: "Доверенный" },
  { value: "ADMIN", label: "Админ" },
];

const ROLE_NAME: Record<string, string> = { USER: "пользователь", TRUSTED: "доверенный", ADMIN: "админ", OWNER: "владелец" };

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

function UsersSection() {
  const me = useAdminConnection((s) => (s.connection.state === "ok" ? s.connection.me : null));
  const canBlock = !!me?.permissions.includes("users.block");
  const canRole = !!me?.permissions.includes("roles.manage");

  const [search, setSearch] = useState("");
  const [role, setRole] = useState("ALL");
  const [limit, setLimit] = useState(STEP);
  const query = useDebounced(search.trim(), 300);
  // Новый поиск или фильтр — снова с первых строк.
  useEffect(() => setLimit(STEP), [query, role]);

  const { data, error, loading, reload } = useAdminQuery(
    () => adminGet<UserPage>("/v1/users", { search: query || undefined, role: role === "ALL" ? undefined : role, limit, offset: 0 }),
    `users:${query}:${role}:${limit}`,
  );

  const changeRole = async (user: User, next: string) => {
    if (next === user.role) return;
    const ok = await runAction(() => adminCall("PUT", path("/v1/users", user.id, "role"), { body: { role: next } }), `${user.displayName}: теперь ${ROLE_NAME[next]}`, toast);
    if (ok) reload();
  };

  const filtered = !!query || role !== "ALL";

  return (
    <>
      <SectionHeader
        title="Пользователи"
        description={data ? `${filtered ? "Найдено" : "Всего"}: ${fmtNumber(data.total)}` : undefined}
        actions={<ReloadButton onClick={reload} loading={loading} />}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search} onValueChange={setSearch} placeholder="Имя, id или Discord id" className="max-w-96 min-w-60 flex-1" />
        <Select value={role} onValueChange={setRole} options={ROLE_FILTER} aria-label="Роль" className="w-44" />
      </div>
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows />
      ) : data.items.length === 0 ? (
        <Card>
          <EmptyState icon={SearchX} title="Никого не нашлось">
            {filtered ? "Попробуйте другое имя или роль." : "Пользователей пока нет."}
          </EmptyState>
        </Card>
      ) : (
        <Card>
          <ul className="flex flex-col">
            {data.items.map((user) => {
              const self = user.id === me?.id;
              const owner = user.role === "OWNER";
              const blocked = user.status === "BLOCKED";
              const locked = self || owner;
              return (
                <li key={user.id} className="flex items-center gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
                  <Avatar url={user.avatarUrl} name={user.displayName} size="sm" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="truncate text-body font-medium text-text-primary">{user.displayName}</span>
                      <RoleBadge role={user.role} />
                      {blocked && <StatusBadge status="danger">заблокирован</StatusBadge>}
                      {self && <span className="text-caption text-text-secondary">это вы</span>}
                    </span>
                    <span className="truncate text-caption text-text-secondary">
                      <span title={fmtDateTime(user.createdAt)}>с {fmtDate(user.createdAt)}</span>
                      {" · "}
                      <span title={fmtDateTime(user.lastSeenAt)}>{user.lastSeenAt ? `был ${fmtAgo(user.lastSeenAt)}` : "не заходил"}</span>
                      {user.activeDevices > 0 && ` · устройств: ${user.activeDevices}`}
                      {user.discordId && (
                        <>
                          {" · Discord "}
                          <span className="font-mono">{user.discordId}</span>
                        </>
                      )}
                    </span>
                  </div>
                  {!locked && canRole && (
                    <Select
                      value={user.role}
                      onValueChange={(v) => void changeRole(user, v)}
                      options={ROLE_OPTIONS}
                      aria-label={`Роль ${user.displayName}`}
                      className="w-40"
                    />
                  )}
                  {!locked &&
                    canBlock &&
                    (blocked ? (
                      <ActionButton
                        label="Разблокировать"
                        icon={LockOpen}
                        variant="ghost"
                        className="w-40"
                        action={() => adminCall("POST", path("/v1/users", user.id, "unblock"))}
                        success={`${user.displayName} снова может входить`}
                        onDone={reload}
                      />
                    ) : (
                      <ActionButton
                        label="Заблокировать"
                        icon={Ban}
                        variant="danger-ghost"
                        className="w-40"
                        confirm={{
                          title: `Заблокировать ${user.displayName}?`,
                          description: "Выйдет на всех устройствах и не сможет войти снова, пока не разблокируете.",
                          danger: true,
                        }}
                        action={() => adminCall("POST", path("/v1/users", user.id, "block"))}
                        success={`${user.displayName} заблокирован`}
                        onDone={reload}
                      />
                    ))}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {data && data.items.length < data.total && (
        <div className="flex items-center justify-center gap-3">
          {limit < MAX ? (
            <Button variant="ghost" disabled={loading} onClick={() => setLimit((l) => Math.min(MAX, l + STEP))}>
              Показать ещё
            </Button>
          ) : (
            <span className="text-label text-text-secondary">Показаны первые {MAX} — уточните поиск</span>
          )}
        </div>
      )}
    </>
  );
}

export const section: AdminSection = {
  id: "users",
  label: "Пользователи",
  icon: Users,
  order: 20,
  permission: "users.view",
  keywords: "аккаунты роли блокировка бан discord",
  component: UsersSection,
};
