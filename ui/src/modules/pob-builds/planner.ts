import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { toast } from "@/design-system";
import { inTauri } from "@/app/window";
import type { FolderMode } from "@/generated/FolderMode";
import type { ImportGroup } from "@/generated/ImportGroup";
import type { PlannerBuild } from "@/generated/PlannerBuild";
import type { PlannerStatus } from "@/generated/PlannerStatus";
import type { PlannerSuggestion } from "@/generated/PlannerSuggestion";
import type { ScanGroup } from "@/generated/ScanGroup";

// Планировщик билдов PoE 2 (shared/docs/poe2-planner.md): записи `poe2PlannerBuilds` — этапы
// файлов `.build` игры; папку игры, лог и подсказки ведёт ядро (src-tauri/src/poe2/planner.rs).

export type { FolderMode, ImportGroup, PlannerBuild, PlannerStatus, PlannerSuggestion, ScanGroup };

export const PLANNER_COLLECTION = "poe2PlannerBuilds";

export const usePlanner = create<{ status: PlannerStatus | null }>(() => ({ status: null }));

export const plannerStatus = () => invoke<PlannerStatus>("planner_status");
export const configure = (change: { mode?: FolderMode; activeBuildId?: string | null }) =>
  invoke<PlannerStatus>("planner_configure", {
    mode: change.mode ?? null,
    // `undefined` — не менять; `null` — снять активный билд.
    activeBuildId: change.activeBuildId ?? null,
    clearActive: change.activeBuildId === null,
  }).then((status) => {
    usePlanner.setState({ status });
    return status;
  });
export const scan = () => invoke<ScanGroup[]>("planner_scan");
export const importGroups = (groups: ImportGroup[], sortKeys: string[]) => invoke<string[]>("planner_import", { groups, sortKeys });
export const setStage = (buildId: string, stageId: string) => invoke<void>("planner_set_stage", { buildId, stageId });
export const nextStage = () => invoke<string | null>("planner_next_stage");
export const dismiss = () => invoke<void>("planner_dismiss");
export const refresh = () => invoke<PlannerStatus>("planner_refresh").then((status) => usePlanner.setState({ status }));
export const openFolder = () => invoke<void>("planner_open_folder");

const switchNow = () =>
  void nextStage().then(
    (name) => name && toast({ status: "success", title: `Этап «${name}» в игре`, description: "Откройте дерево пассивных умений заново — подсветка обновится." }),
    (e: unknown) => toast({ status: "danger", title: "Этап не переключён", description: String(e) }),
  );

/** Состояние ядра и тосты подсказок — один раз в корне главного окна. */
export function usePlannerSync() {
  useEffect(() => {
    if (!inTauri) return;
    void plannerStatus().then((status) => usePlanner.setState({ status }));
    const unlisteners = [
      listen<PlannerStatus>("planner-status", (e) => usePlanner.setState({ status: e.payload })),
      listen<PlannerSuggestion>("planner-suggestion", ({ payload: s }) =>
        toast({
          status: "info",
          title: `${s.character} — ${s.level} уровень: пора на «${s.stageName}»`,
          description: s.buildName,
          actions: [
            { label: "Переключить", primary: true, onClick: switchNow },
            { label: "Не сейчас", onClick: () => void dismiss() },
          ],
        }),
      ),
      listen<string>("planner-switched", (e) => toast({ status: "success", title: `Этап «${e.payload}» в игре` })),
    ];
    return () => unlisteners.forEach((p) => void p.then((fn) => fn()));
  }, []);
}

/** Активный этап билда: выбранный, иначе первый. */
export function activeStage(build: PlannerBuild) {
  return build.stages.find((s) => s.id === build.activeStageId) ?? build.stages[0];
}

/** «Monk1» → «Monk»: восхождение в файлах игры — внутренний id. */
export const ascendancyLabel = (id: string | null) => (id ? id.replace(/\d+$/, "") : null);

export { switchNow };
