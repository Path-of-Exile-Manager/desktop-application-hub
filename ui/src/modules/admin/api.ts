import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AdminReply } from "@/generated/AdminReply";
import type { AdminLogEntry } from "@/generated/AdminLogEntry";
import { inTauri } from "@/app/window";
import { useAdminSettings } from "./store";

// Запросы к api-admin — только через ядро (`admin_request`, src-tauri/src/admin.rs): токен приложения,
// адрес из настроек админки, на 401 — обмен токена и повтор. Здесь — обёртки и хук загрузки для разделов.

export type { AdminLogEntry, AdminReply };

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type CallOptions = {
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
};

/** Ошибка запроса словами: сеть, вход, права, ошибка сервера. */
export class AdminCallError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: number | null,
  ) {
    super(message);
  }
}

const KNOWN: Record<number, string> = {
  [-800000]: "api-admin не принял вход — проверьте, что у него открытый ключ того сервера, куда вошло приложение",
  [-800001]: "нет прав на это действие",
  [-800003]: "нельзя менять свой аккаунт",
  [-800004]: "роль «Владелец» здесь не выдаётся",
  [-800005]: "владельца нельзя заблокировать или понизить",
  [-1400000]: "такой задачи воркер ещё не запускал",
  [-1400001]: "задача сейчас выполняется — перезапустить можно после",
};

export function describe(reply: AdminReply): string {
  if (reply.status === 0) return reply.errors[0]?.message ?? "нет связи с api-admin";
  const first = reply.errors[0];
  if (first?.code != null && KNOWN[first.code]) return KNOWN[first.code];
  return first?.message || `HTTP ${reply.status}`;
}

/**
 * Демо-ответ (`?demo=admin`, только `pnpm dev` в браузере): маршруты из `demo/*.ts` — каждый файл
 * экспортирует `routes`. `undefined` — такого маршрута в демо нет.
 */
export type DemoRoute = { method: Method; path: RegExp; reply: (match: RegExpMatchArray, options: CallOptions) => unknown };
let demoRoutes: DemoRoute[] | null = null;
export function setDemoRoutes(routes: DemoRoute[]) {
  demoRoutes = routes;
}

/** Сырой ответ (для раздела «Запросы»): ошибки не бросаются. */
export async function adminRaw(method: Method, path: string, options: CallOptions = {}): Promise<AdminReply> {
  if (!inTauri && demoRoutes) {
    for (const route of demoRoutes) {
      const match = route.method === method ? path.match(route.path) : null;
      if (match) return { status: 200, ok: true, result: (route.reply(match, options) ?? null) as AdminReply["result"], errors: [], ms: 12 };
    }
    return { status: 404, ok: false, result: null, errors: [{ code: null, message: `в демо нет ${method} ${path}`, field: null }], ms: 3 };
  }
  if (!inTauri) return { status: 0, ok: false, result: null, errors: [{ code: null, message: "админка работает только в приложении", field: null }], ms: 0 };
  const query = Object.entries(options.query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => [k, String(v)] as [string, string]);
  return invoke<AdminReply>("admin_request", {
    baseUrl: useAdminSettings.getState().url,
    method,
    path,
    query: query.length ? query : null,
    body: options.body === undefined ? null : options.body,
  });
}

/** Запрос с разбором: `result` или `AdminCallError`. */
export async function adminCall<T>(method: Method, path: string, options: CallOptions = {}): Promise<T> {
  const reply = await adminRaw(method, path, options);
  if (!reply.ok) throw new AdminCallError(describe(reply), reply.status, reply.errors[0]?.code ?? null);
  return reply.result as T;
}

export const adminGet = <T,>(path: string, query?: CallOptions["query"]) => adminCall<T>("GET", path, { query });

export const loadAdminLog = () => (inTauri ? invoke<AdminLogEntry[]>("admin_log") : Promise.resolve([]));
export const clearAdminLog = () => (inTauri ? invoke<void>("admin_log_clear") : Promise.resolve());

/** Путь с экранированными сегментами: `path("/v1/users", id, "block")`. */
export function path(...parts: (string | number)[]): string {
  return parts.map((p, i) => (i === 0 ? String(p) : encodeURIComponent(String(p)))).join("/");
}

/**
 * Загрузка данных раздела: перезапрос при смене `key` и адреса api-admin, `reload()` — после изменений.
 * Старый ответ, пришедший после нового запроса, отбрасывается.
 */
export function useAdminQuery<T>(load: () => Promise<T>, key: string) {
  const url = useAdminSettings((s) => s.url);
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  const reload = useCallback(() => {
    const id = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    loadRef.current().then(
      (data) => id === seq.current && setState({ data, error: null, loading: false }),
      (e: unknown) => id === seq.current && setState((s) => ({ data: s.data, error: e instanceof Error ? e.message : String(e), loading: false })),
    );
  }, []);

  useEffect(reload, [reload, key, url]);
  return { ...state, reload };
}

/** Действие с журналом: успех — тост, ошибка — тост с причиной; возвращает, удалось ли. */
export async function runAction(action: () => Promise<unknown>, success: string, toastFn: (t: { status: "success" | "warning"; title: string; description?: string }) => void): Promise<boolean> {
  try {
    await action();
    toastFn({ status: "success", title: success });
    return true;
  } catch (e) {
    toastFn({ status: "warning", title: "Не получилось", description: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
