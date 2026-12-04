import { useEffect } from "react";
import { loadProfile, useAccount } from "@/app/account";
import { inTauri } from "@/app/window";
import { useAdminAccess } from "./store";

const NONE: string[] = [];

/**
 * Право на админку — по профилю api-hub (`/v1/me`): при входе и запуске. Только чтобы показать модуль
 * «Админка» в навигации; каждое действие всё равно проверяет api-admin. Ставится один раз в корне.
 */
export function useAdminAccessSync() {
  const userId = useAccount((a) => (a.status?.state === "signedIn" ? (a.status.user?.id ?? "signed-in") : null));
  useEffect(() => {
    // В браузере (`pnpm dev`) ядра нет: право задаёт демо (`?demo=admin`).
    if (!inTauri) return;
    if (!userId) {
      useAdminAccess.setState({ allowed: false, permissions: NONE });
      return;
    }
    let cancelled = false;
    loadProfile().then(
      (profile) => {
        if (cancelled) return;
        const permissions = profile.permissions ?? NONE;
        useAdminAccess.setState({ allowed: permissions.includes("admin.access"), permissions });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [userId]);
}
