import { useEffect, useState } from "react";
import { Eraser, Send, Terminal } from "lucide-react";
import { Button, Card, CardHeader, CardSection, cx, Input, Select, StatusBadge } from "@/design-system";
import { adminRaw, clearAdminLog, loadAdminLog, type AdminLogEntry, type AdminReply, type Method } from "../api";
import type { AdminSection } from "../sections";
import { SectionHeader } from "../ui";

// «Запросы»: любой запрос к api-admin (с заготовками) и журнал последних 100 запросов ядра — для отладки.

const METHODS: Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

const PRESETS: { label: string; method: Method; path: string; body?: string }[] = [
  { label: "Кто я", method: "GET", path: "/v1/me" },
  { label: "Сводка", method: "GET", path: "/v1/overview" },
  { label: "Задачи воркера", method: "GET", path: "/v1/jobs" },
  { label: "Пользователи", method: "GET", path: "/v1/users?limit=20" },
  { label: "Журнал действий", method: "GET", path: "/v1/admin-actions" },
  { label: "Релизы приложения", method: "GET", path: "/v1/app-releases" },
  { label: "Лиги PoE 1", method: "GET", path: "/v1/leagues" },
  { label: "Лиги PoE 2", method: "GET", path: "/v1/poe2/leagues" },
  { label: "Пороги цены", method: "GET", path: "/v1/price-settings" },
  { label: "Несопоставленные", method: "GET", path: "/v1/price-unmatched?limit=20" },
  { label: "Пул поисков PoE 1", method: "GET", path: "/v1/build-market" },
  { label: "Хайдауты PoE 1", method: "GET", path: "/v1/hideouts/poe1" },
  { label: "Лут-фильтр PoE 1", method: "GET", path: "/v1/loot-filter/poe1" },
  { label: "Поиск карт", method: "GET", path: "/v1/map-search" },
];

const time = (ms: number) => new Date(ms).toLocaleTimeString("ru-RU");

function splitQuery(full: string): { path: string; query: Record<string, string> } {
  const [p, q = ""] = full.split("?");
  return { path: p, query: Object.fromEntries(new URLSearchParams(q)) };
}

function statusTone(status: number) {
  return status === 0 ? "danger" : status < 300 ? "success" : status < 500 ? "warning" : "danger";
}

function RequestsSection() {
  const [method, setMethod] = useState<Method>("GET");
  const [target, setTarget] = useState("/v1/me");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<AdminReply | null>(null);
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [log, setLog] = useState<AdminLogEntry[]>([]);
  const refreshLog = () => void loadAdminLog().then(setLog);
  useEffect(refreshLog, []);

  const send = async () => {
    let parsed: unknown = undefined;
    if (body.trim() && method !== "GET" && method !== "DELETE") {
      try {
        parsed = JSON.parse(body);
      } catch (e) {
        setBodyError(`тело — не JSON: ${String(e)}`);
        return;
      }
    }
    setBodyError(null);
    setBusy(true);
    const { path, query } = splitQuery(target.trim());
    try {
      setReply(await adminRaw(method, path, { query, body: parsed }));
    } catch (e) {
      setReply({ status: 0, ok: false, result: null, errors: [{ code: null, message: String(e), field: null }], ms: 0 });
    }
    setBusy(false);
    refreshLog();
  };

  return (
    <>
      <SectionHeader title="Запросы" description="Любой запрос к api-admin от вашего имени. Изменения пишутся в журнал действий, как из разделов." />
      <Card>
        <CardSection className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={method} onValueChange={(v) => setMethod(v as Method)} options={METHODS.map((m) => ({ value: m, label: m }))} className="w-28" />
            <Input value={target} onChange={(e) => setTarget(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void send()} className="min-w-60 flex-1 font-mono" spellCheck={false} />
            <Button variant="primary" icon={Send} disabled={busy || !target.startsWith("/v1/")} onClick={() => void send()}>
              Отправить
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setMethod(p.method);
                  setTarget(p.path);
                  setBody(p.body ?? "");
                }}
                className="rounded-sm border border-border-subtle px-2 py-0.5 text-caption text-text-secondary transition-colors hover:border-border-default hover:text-text-primary"
              >
                {p.label}
              </button>
            ))}
          </div>
          {method !== "GET" && method !== "DELETE" && (
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder='{"held": true}'
              spellCheck={false}
              className="min-h-24 rounded-md border border-border-default bg-bg-app px-3 py-2 font-mono text-label text-text-primary focus:border-border-focus focus:outline-none"
            />
          )}
          {bodyError && <p className="text-label text-status-danger-fg">{bodyError}</p>}
        </CardSection>
        {reply && (
          <CardSection className="flex flex-col gap-2">
            <p className="flex items-center gap-2 text-label text-text-secondary">
              <StatusBadge status={statusTone(reply.status)}>{reply.status || "нет связи"}</StatusBadge>
              {reply.ms} мс
              {reply.errors.length > 0 && <span className="text-status-warning-fg">{reply.errors.map((e) => (e.code != null ? `${e.code}: ${e.message}` : e.message)).join(" · ")}</span>}
            </p>
            <pre className="max-h-120 overflow-auto rounded-md bg-bg-app px-3 py-2 font-mono text-caption text-text-primary">{JSON.stringify(reply.result, null, 2)}</pre>
          </CardSection>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Журнал запросов"
          aside={
            <Button
              variant="ghost"
              icon={Eraser}
              className="-my-1 h-7 text-label"
              disabled={!log.length}
              onClick={() => void clearAdminLog().then(refreshLog)}
            >
              Очистить
            </Button>
          }
        />
        <CardSection className="flex flex-col">
          {!log.length && <p className="text-label text-text-secondary">Запросов ещё не было.</p>}
          {log.map((entry, i) => (
            <details key={`${entry.at}-${i}`} className="group border-b border-border-subtle py-1.5 last:border-b-0">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-label">
                <StatusBadge status={statusTone(entry.status)}>{entry.status || "—"}</StatusBadge>
                <span className="font-mono text-text-primary">{entry.method}</span>
                <span className={cx("min-w-0 flex-1 truncate font-mono text-text-secondary")}>{entry.path}</span>
                <span className="shrink-0 text-caption text-text-secondary">
                  {entry.ms} мс · {time(entry.at)}
                </span>
              </summary>
              {entry.requestBody && <pre className="mt-1.5 overflow-auto rounded-md bg-bg-app px-3 py-2 font-mono text-caption text-text-secondary">{entry.requestBody}</pre>}
              <pre className="mt-1.5 max-h-80 overflow-auto rounded-md bg-bg-app px-3 py-2 font-mono text-caption break-all whitespace-pre-wrap text-text-secondary">{entry.response}</pre>
            </details>
          ))}
        </CardSection>
      </Card>
    </>
  );
}

export const section: AdminSection = { id: "requests", label: "Запросы", icon: Terminal, order: 100, keywords: "api запрос отладка журнал", component: RequestsSection };
