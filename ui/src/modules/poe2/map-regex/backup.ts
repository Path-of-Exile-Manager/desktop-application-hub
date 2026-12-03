/**
 * Копия наборов RegEx PoE2: все наборы (камни и таблички) одним JSON в буфер обмена и обратно.
 * Сайт «Атлас» PoE2 не знает, поэтому импорт — только из нашей копии; наборы карт PoE1 (наша копия
 * или сайт) узнаются и отклоняются с подсказкой.
 */
import { EXPORT_FORMAT as POE1_FORMAT } from "@/modules/map-regex/backup";
import { NAME_MAX, normalizePreset, SCOPE_LABEL, type Poe2MapRegexPreset } from "./model";

export const POE2_EXPORT_FORMAT = "poe-manager.poe2-map-regex";

/** Набор без полей хранилища: id, порядок и дата появятся при записи. */
export type Poe2PresetDraft = Omit<Poe2MapRegexPreset, "id" | "sortKey" | "createdAt">;

export type Poe2BackupImport = { presets: Poe2PresetDraft[] };

export function exportPoe2Presets(presets: Poe2MapRegexPreset[]): string {
  const strip = ({ id: _id, sortKey: _sortKey, ...rest }: Poe2MapRegexPreset) => rest;
  return JSON.stringify({ format: POE2_EXPORT_FORMAT, version: 1, presets: presets.map(strip) }, null, 2);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Текст копии → наборы, или ошибка словами. */
export function parsePoe2Backup(text: string): Poe2BackupImport | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return "Это не JSON. Вставьте копию наборов этой вкладки (меню набора → «Экспорт наборов»).";
  }
  if (isRecord(raw) && (raw.format === POE1_FORMAT || (raw.format === undefined && Array.isArray(raw.presets))))
    return "Это наборы карт PoE 1 — переключитесь на PoE 1 в шапке и импортируйте там.";
  if (!isRecord(raw) || raw.format !== POE2_EXPORT_FORMAT) return "Не похоже на копию наборов путевых камней и табличек.";
  const list = Array.isArray(raw.presets) ? raw.presets : [];
  const presets = list
    .map((p) => normalizePreset(isRecord(p) ? { ...p, id: "x" } : null))
    .filter((p): p is Poe2MapRegexPreset => p !== null)
    .map(({ id: _id, sortKey: _sortKey, createdAt: _createdAt, ...rest }) => ({ ...rest, name: cleanName(rest.name, rest.scope) }));
  if (!presets.length) return "В копии нет ни одного набора.";
  return { presets };
}

function cleanName(value: string, scope: Poe2MapRegexPreset["scope"]): string {
  const name = value.trim().replace(/\s+/g, " ").slice(0, NAME_MAX);
  return name || SCOPE_LABEL[scope];
}
