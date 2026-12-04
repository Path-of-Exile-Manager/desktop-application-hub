import { create } from "zustand";
import { adminRaw, describe } from "./api";

// Связь с api-admin: «Проверить» — health (жив ли) и /v1/me (принят ли вход, какая роль и права).

export type AdminMe = { id: string; role: string; permissions: string[] };

export type AdminConnection =
  | { state: "idle" | "checking" }
  | { state: "offline" | "unauthorized" | "forbidden" | "error"; message: string }
  | { state: "ok"; me: AdminMe; ms: number };

export const useAdminConnection = create<{ connection: AdminConnection }>(() => ({ connection: { state: "idle" } }));

let seq = 0;

export async function checkAdminConnection(): Promise<void> {
  const id = ++seq;
  const set = (connection: AdminConnection) => id === seq && useAdminConnection.setState({ connection });
  set({ state: "checking" });
  const health = await adminRaw("GET", "/v1/health");
  if (health.status === 0) return void set({ state: "offline", message: describe(health) });
  const me = await adminRaw("GET", "/v1/me");
  if (me.ok) return void set({ state: "ok", me: me.result as unknown as AdminMe, ms: me.ms });
  if (me.status === 401) return void set({ state: "unauthorized", message: describe(me) });
  if (me.status === 403) return void set({ state: "forbidden", message: describe(me) });
  set({ state: "error", message: describe(me) });
}

/** Есть ли у админа право (по /v1/me api-admin); раздел без права скрыт. */
export function hasPermission(connection: AdminConnection, permission: string | undefined): boolean {
  return connection.state === "ok" && (!permission || connection.me.permissions.includes(permission));
}
