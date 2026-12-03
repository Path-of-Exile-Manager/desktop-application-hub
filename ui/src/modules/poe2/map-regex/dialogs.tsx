import { useMemo, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { Button, Dialog, RadioGroup, StatusIcon, cx, fieldClasses } from "@/design-system";
import { parsePoe2Backup, type Poe2BackupImport } from "./backup";
import { modText, SCOPE_LABEL, type Poe2MapRegexPreset, type Poe2MapScope, type Poe2SearchIndex } from "./model";
import { parseBest, type Poe2ParsedExpression } from "./parse";

// Диалоги RegEx PoE2: вставка готового выражения и импорт копии наборов (как у карт PoE1,
// modules/map-regex/dialogs.tsx). Монтируются только открытыми.

type DialogBase = { onClose: () => void };

const closeOn = (onClose: () => void) => (open: boolean) => !open && onClose();

const SHOWN_UNMATCHED = 8;

/**
 * Вставить готовую строку (свою, с сайта, из чата): она разбирается и как путевые камни, и как
 * таблички, на обоих языках — берётся вариант, где узнано больше. Моды и параметры активного набора
 * той области заменяются распознанными.
 */
export function ImportExpressionDialog({ preset, indexes, onApply, onClose }: DialogBase & {
  preset: Poe2MapRegexPreset;
  indexes: Record<Poe2MapScope, Poe2SearchIndex>;
  onApply: (parsed: Poe2ParsedExpression) => void;
}) {
  const [text, setText] = useState("");
  const parsed = useMemo(() => (text.trim() ? parseBest(text, indexes, preset.scope, preset.lang) : null), [text, indexes, preset.scope, preset.lang]);

  const avoid = parsed ? Object.values(parsed.mods).filter((c) => c === "AVOID").length : 0;
  const want = parsed ? Object.values(parsed.mods).filter((c) => c === "WANT").length : 0;
  const options = parsed ? Object.keys(parsed.numbers).length + Object.keys(parsed.flags).length + (parsed.rarity.keys.length ? 1 : 0) + (parsed.tier ? 1 : 0) : 0;
  const index = parsed ? indexes[parsed.scope] : null;
  const otherScope = parsed !== null && parsed.recognized > 0 && parsed.scope !== preset.scope;
  const otherLang = parsed !== null && parsed.recognized > 0 && parsed.lang !== preset.lang;

  return (
    <Dialog
      open
      onOpenChange={closeOn(onClose)}
      title="Вставить выражение"
      description="Моды и параметры набора заменятся распознанными из строки."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Отмена
          </Button>
          <Button
            variant="primary"
            disabled={!parsed?.recognized}
            onClick={() => {
              if (parsed) onApply(parsed);
              onClose();
            }}
          >
            Применить
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <textarea
          autoFocus
          spellCheck={false}
          aria-label="Строка поиска"
          placeholder={'"!eflect" "ack size.*([3-9].|\\d..)%" "tier (14|15|16)\\)"'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={cx(fieldClasses, "h-24 resize-none py-2 font-mono text-label")}
        />
        {parsed && (
          <div className="flex flex-col gap-1.5 text-label text-text-secondary">
            <p className="flex items-center gap-2">
              <StatusIcon status={parsed.recognized ? "success" : "danger"} />
              {parsed.recognized
                ? `${SCOPE_LABEL[parsed.scope]}: исключить ${avoid} · нужные ${want}${want ? ` (${parsed.wantMode === "ALL" ? "все" : "любой"})` : ""} · параметров ${options}`
                : "Ничего не распознано — ни для камней, ни для табличек, ни на одном языке"}
            </p>
            {otherScope && (
              <p className="flex items-center gap-2">
                <StatusIcon status="info" />
                Строка для {parsed.scope === "TABLET" ? "табличек" : "путевых камней"} — заменится набор «{SCOPE_LABEL[parsed.scope]}», вкладка переключится.
              </p>
            )}
            {otherLang && (
              <p className="flex items-center gap-2">
                <StatusIcon status="info" />
                Строка для клиента на {parsed.lang === "RU" ? "русском" : "английском"} — язык набора переключится.
              </p>
            )}
            {index && parsed.conflicts.length > 0 && (
              <p className="flex items-start gap-2">
                <StatusIcon status="warning" />
                <span>
                  И в «исключить», и в «нужные» — оставлено в нужных:{" "}
                  {parsed.conflicts
                    .map((id) => index.modById.get(id))
                    .filter((m) => m !== undefined)
                    .map((m) => `«${modText(m, parsed.lang)}»`)
                    .join(", ")}
                </span>
              </p>
            )}
            {parsed.unmatched.length > 0 && (
              <div className="flex items-start gap-2">
                <StatusIcon status="warning" />
                <span className="flex min-w-0 flex-wrap items-center gap-1">
                  Не распознано:
                  {parsed.unmatched.slice(0, SHOWN_UNMATCHED).map((part, i) => (
                    <code key={i} className="rounded-sm bg-bg-hover px-1.5 py-0.5 font-mono text-text-primary">
                      {part}
                    </code>
                  ))}
                  {parsed.unmatched.length > SHOWN_UNMATCHED && <span>и ещё {parsed.unmatched.length - SHOWN_UNMATCHED}</span>}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Копия наборов этой вкладки (файл или вставленный JSON) → новые наборы камней и табличек. */
export function ImportPresetsDialog({ existing, onImport, onClose }: DialogBase & {
  /** Сколько наборов PoE2 сейчас (0 — выбора «заменить» нет). */
  existing: number;
  onImport: (backup: Poe2BackupImport, replace: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"add" | "replace">("add");
  const file = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => (text.trim() ? parsePoe2Backup(text) : null), [text]);
  const ok = parsed !== null && typeof parsed !== "string";
  const count = (scope: Poe2MapScope) => (ok ? parsed.presets.filter((p) => p.scope === scope).length : 0);

  return (
    <Dialog
      open
      onOpenChange={closeOn(onClose)}
      title="Импорт наборов"
      description="Копия наборов путевых камней и табличек (меню набора → «Экспорт наборов»)."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Отмена
          </Button>
          <Button
            variant="primary"
            disabled={!ok}
            onClick={() => {
              if (ok) onImport(parsed, mode === "replace" && existing > 0);
              onClose();
            }}
          >
            Импортировать
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Button icon={FileUp} onClick={() => file.current?.click()}>
            Выбрать файл…
          </Button>
          <span className="text-label text-text-secondary">или вставьте JSON ниже</span>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => void e.target.files?.[0]?.text().then(setText)} />
        </div>
        <textarea
          spellCheck={false}
          aria-label="JSON наборов"
          placeholder='{"format":"poe-manager.poe2-map-regex","presets":[…]}'
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={cx(fieldClasses, "h-24 resize-none py-2 font-mono text-label")}
        />
        {parsed !== null && (
          <div className="flex flex-col gap-1.5 text-label text-text-secondary">
            {typeof parsed === "string" ? (
              <p className="flex items-center gap-2">
                <StatusIcon status="danger" />
                {parsed}
              </p>
            ) : (
              <>
                <p className="flex items-start gap-2">
                  <StatusIcon status="success" />
                  <span>
                    Путевых камней: {count("WAYSTONE")}, табличек: {count("TABLET")} —{" "}
                    {parsed.presets
                      .slice(0, 6)
                      .map((p) => `«${p.name}»`)
                      .join(", ")}
                    {parsed.presets.length > 6 ? ` и ещё ${parsed.presets.length - 6}` : ""}
                  </span>
                </p>
                {existing > 0 && (
                  <RadioGroup
                    aria-label="Что сделать с текущими наборами"
                    value={mode}
                    onValueChange={(v) => setMode(v as "add" | "replace")}
                    orientation="horizontal"
                    options={[
                      { value: "add", label: "Добавить к текущим" },
                      { value: "replace", label: `Заменить все (${existing})` },
                    ]}
                    className="mt-1"
                  />
                )}
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
