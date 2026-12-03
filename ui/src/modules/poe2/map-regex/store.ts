import { useEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { toast } from "@/design-system";
import { deleteRecord, listRecords, putRecord, sortKeyBetween, useSync } from "@/app/sync";
import { inTauri } from "@/app/window";
import { normalizePreset, presetDefaults, type GameLang, type Poe2MapRegexPreset, type Poe2MapScope } from "./model";

// Наборы RegEx PoE2 — коллекция `poe2MapRegexPresets` (user.db, синхронизируется с аккаунтом).
// Как у карт PoE1: правка видна сразу, а пишется с задержкой; пока наборов области нет, на экране
// черновик, он сохраняется при первой правке.

const COLLECTION = "poe2MapRegexPresets";
const SAVE_DELAY_MS = 400;
export const DRAFT_ID = "draft";

const DRAFT_NAME: Record<Poe2MapScope, string> = { WAYSTONE: "Мои путевые камни", TABLET: "Мои таблички" };

type State = {
  presets: Poe2MapRegexPreset[] | null;
  drafts: Record<Poe2MapScope, Poe2MapRegexPreset>;
};

function newDraft(scope: Poe2MapScope): Poe2MapRegexPreset {
  return { ...presetDefaults(scope), id: `${DRAFT_ID}-${scope}`, name: DRAFT_NAME[scope], sortKey: "", createdAt: "" };
}

const isDraft = (id: string) => id.startsWith(`${DRAFT_ID}-`);

export const usePoe2Presets = create<State>(() => ({ presets: null, drafts: { WAYSTONE: newDraft("WAYSTONE"), TABLET: newDraft("TABLET") } }));

/** Вид вкладки — настройка этого компьютера. */
type ViewState = {
  scope: Poe2MapScope;
  active: Partial<Record<Poe2MapScope, string>>;
  setScope: (scope: Poe2MapScope) => void;
  setActive: (scope: Poe2MapScope, id: string) => void;
};

export const usePoe2RegexView = create<ViewState>()(
  persist(
    (set) => ({
      scope: "WAYSTONE",
      active: {},
      setScope: (scope) => set({ scope }),
      setActive: (scope, id) => set((s) => ({ active: { ...s.active, [scope]: id } })),
    }),
    { name: "poe-manager.poe2-map-regex-view", version: 1 },
  ),
);

const bySortKey = (a: Poe2MapRegexPreset, b: Poe2MapRegexPreset) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0);
const NO_PRESETS: Poe2MapRegexPreset[] = [];

/** Наборы области. */
export function useScopePresets(scope: Poe2MapScope): Poe2MapRegexPreset[] {
  const presets = usePoe2Presets((s) => s.presets ?? NO_PRESETS);
  return presets.filter((p) => p.scope === scope);
}

/** Набор на экране: выбранный в области, иначе первый, иначе черновик. */
export function useActivePreset(scope: Poe2MapScope): Poe2MapRegexPreset {
  const activeId = usePoe2RegexView((s) => s.active[scope]);
  return usePoe2Presets((s) => {
    const own = s.presets?.filter((p) => p.scope === scope) ?? [];
    return own.find((p) => p.id === activeId) ?? own[0] ?? s.drafts[scope];
  });
}

const pending = new Map<string, ReturnType<typeof setTimeout>>();

export async function reloadPresets(): Promise<void> {
  if (!inTauri) {
    usePoe2Presets.setState({ presets: [] });
    return;
  }
  const loaded = (await listRecords<unknown>(COLLECTION)).map(normalizePreset).filter((p): p is Poe2MapRegexPreset => p !== null);
  const local = usePoe2Presets.getState().presets ?? [];
  const merged = loaded.map((p) => (pending.has(p.id) ? (local.find((l) => l.id === p.id) ?? p) : p));
  usePoe2Presets.setState({ presets: merged.sort(bySortKey) });
}

/** Наборы — по состоянию синхронизации (приходят и с других устройств). Ставится страницей. */
export function usePresetsSync() {
  const count = useSync((s) => s.status?.counts[COLLECTION]);
  const revision = useSync((s) => s.status?.revision);
  useEffect(() => {
    reloadPresets().catch((e: unknown) => toast({ status: "danger", title: "Наборы не прочитаны", description: String(e) }));
  }, [count, revision]);
}

const fail = (e: unknown) => toast({ status: "danger", title: "Набор не сохранён", description: String(e) });

/** Правка набора: на экране сразу, в базу — с задержкой; черновик при первой правке становится набором. */
export function updatePreset(preset: Poe2MapRegexPreset, change: (p: Poe2MapRegexPreset) => Poe2MapRegexPreset): void {
  if (isDraft(preset.id)) {
    usePoe2Presets.setState((s) => ({ drafts: { ...s.drafts, [preset.scope]: change(s.drafts[preset.scope]) } }));
    void saveDraft(preset.scope).catch(fail);
    return;
  }
  usePoe2Presets.setState((s) => ({ presets: (s.presets ?? []).map((p) => (p.id === preset.id ? change(p) : p)) }));
  clearTimeout(pending.get(preset.id));
  pending.set(
    preset.id,
    setTimeout(() => {
      pending.delete(preset.id);
      const latest = usePoe2Presets.getState().presets?.find((p) => p.id === preset.id);
      if (latest) void putRecord(COLLECTION, latest).catch(fail);
    }, SAVE_DELAY_MS),
  );
}

const saving = new Set<Poe2MapScope>();

async function saveDraft(scope: Poe2MapScope): Promise<void> {
  if (saving.has(scope)) return;
  saving.add(scope);
  try {
    const draft = usePoe2Presets.getState().drafts[scope];
    const saved = await insert(draft.name, draft.lang, scope, draft);
    // Правки, пришедшие пока черновик сохранялся, — поверх сохранённого.
    const latest = usePoe2Presets.getState().drafts[scope];
    usePoe2Presets.setState((s) => ({ drafts: { ...s.drafts, [scope]: newDraft(scope) } }));
    if (latest !== draft && saved) updatePreset(saved, () => ({ ...latest, id: saved.id, sortKey: saved.sortKey, createdAt: saved.createdAt }));
  } finally {
    saving.delete(scope);
  }
}

async function insert(name: string, lang: GameLang, scope: Poe2MapScope, from?: Poe2MapRegexPreset): Promise<Poe2MapRegexPreset | null> {
  const last = usePoe2Presets.getState().presets?.at(-1)?.sortKey ?? null;
  const base = from ? { ...from } : { ...presetDefaults(scope), lang };
  const { id: _id, ...fields } = { ...base, id: "" };
  const saved = normalizePreset(await putRecord(COLLECTION, { ...fields, name, scope, sortKey: await sortKeyBetween(last, null), createdAt: new Date().toISOString() }));
  if (!saved) return null;
  usePoe2Presets.setState((s) => ({ presets: [...(s.presets ?? []), saved].sort(bySortKey) }));
  usePoe2RegexView.getState().setActive(scope, saved.id);
  return saved;
}

export async function createPreset(name: string, lang: GameLang, scope: Poe2MapScope): Promise<void> {
  await insert(name, lang, scope);
}

/** Набор на экране области вне компонента (как `useActivePreset`). */
export function activePresetOf(scope: Poe2MapScope): Poe2MapRegexPreset {
  const activeId = usePoe2RegexView.getState().active[scope];
  const s = usePoe2Presets.getState();
  const own = s.presets?.filter((p) => p.scope === scope) ?? [];
  return own.find((p) => p.id === activeId) ?? own[0] ?? s.drafts[scope];
}

/**
 * Записать импортированные наборы в конец списка; `replace` — сначала удалить все наборы PoE2
 * (камни и таблички). Активным в каждой области становится первый импортированный её набор.
 * Возвращает, сколько записано.
 */
export async function importPresets(drafts: Omit<Poe2MapRegexPreset, "id" | "sortKey" | "createdAt">[], replace: boolean): Promise<number> {
  if (!inTauri || !drafts.length) return 0;
  const existing = usePoe2Presets.getState().presets ?? [];
  if (replace) {
    for (const p of existing) {
      clearTimeout(pending.get(p.id));
      pending.delete(p.id);
      await deleteRecord(COLLECTION, p.id);
    }
  }
  let last = replace ? null : (existing.at(-1)?.sortKey ?? null);
  const saved: Poe2MapRegexPreset[] = [];
  for (const draft of drafts) {
    const sortKey = await sortKeyBetween(last, null);
    const record = normalizePreset(await putRecord(COLLECTION, { ...draft, sortKey, createdAt: new Date().toISOString() }));
    if (!record) continue;
    saved.push(record);
    last = sortKey;
  }
  usePoe2Presets.setState({ presets: [...(replace ? [] : existing), ...saved].sort(bySortKey) });
  for (const scope of ["WAYSTONE", "TABLET"] as const) {
    const first = saved.find((p) => p.scope === scope);
    if (first) usePoe2RegexView.getState().setActive(scope, first.id);
  }
  return saved.length;
}

export async function deletePreset(preset: Poe2MapRegexPreset): Promise<void> {
  if (isDraft(preset.id)) return;
  clearTimeout(pending.get(preset.id));
  pending.delete(preset.id);
  await deleteRecord(COLLECTION, preset.id);
  usePoe2Presets.setState((s) => ({ presets: (s.presets ?? []).filter((p) => p.id !== preset.id) }));
}
