import { useMemo, useState } from "react";
import { Check, Pencil, Trash2 } from "lucide-react";
import { Button, Dialog, IconButton, Input, RARITY_TEXT, cx } from "@/design-system";
import { poe2Rarity } from "@/app/poe2-item-view";
import { entryName, poe2Damage, type Poe2PoolEntry } from "./model";
import { usePoe2Pool } from "./store";

/** Краткая сводка предмета: DPS у оружия, иначе защита и дух. */
function summary(entry: Poe2PoolEntry): string {
  const { item } = entry;
  const d = poe2Damage(item.weapon);
  if (d) return `${d.perSecond ? "DPS" : "удар"} ${d.total.toFixed(1)}${d.physical ? ` · физ ${d.physical.toFixed(1)}` : ""}${d.elemental ? ` · стих ${d.elemental.toFixed(1)}` : ""}${d.chaos ? ` · хаос ${d.chaos.toFixed(1)}` : ""}`;
  const parts = [
    item.defence?.armour && `броня ${item.defence.armour}`,
    item.defence?.evasion && `уклонение ${item.defence.evasion}`,
    item.defence?.energyShield && `ES ${item.defence.energyShield}`,
    item.defence?.block && `блок ${item.defence.block}%`,
    item.spirit && `дух ${item.spirit}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : `${item.mods.reduce((n, m) => n + m.lines.length, 0)} строк модов`;
}

function EntryRow({ entry }: { entry: Poe2PoolEntry }) {
  const remove = usePoe2Pool((s) => s.remove);
  const rename = usePoe2Pool((s) => s.rename);
  const [editing, setEditing] = useState<string | null>(null);
  const save = () => {
    if (editing !== null) rename(entry.id, editing);
    setEditing(null);
  };
  return (
    <li className="flex items-center gap-2 py-1.5">
      <div className="flex min-w-0 flex-1 flex-col">
        {editing !== null ? (
          <Input
            autoFocus
            value={editing}
            placeholder={entry.item.name}
            onChange={(e) => setEditing(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") {
                e.stopPropagation();
                setEditing(null);
              }
            }}
            onBlur={save}
          />
        ) : (
          <span className={cx("truncate text-body font-semibold", RARITY_TEXT[poe2Rarity(entry.item.rarity)])}>{entryName(entry)}</span>
        )}
        <span className="truncate text-label text-text-secondary">
          {entry.baseName} · {summary(entry)}
        </span>
      </div>
      {editing !== null ? (
        <IconButton icon={Check} label="Сохранить" onMouseDown={(e) => e.preventDefault()} onClick={save} />
      ) : (
        <IconButton icon={Pencil} label="Переименовать" onClick={() => setEditing(entry.label ?? "")} />
      )}
      <IconButton icon={Trash2} label="Убрать из пула" onClick={() => remove(entry.id)} />
    </li>
  );
}

/** Пул предметов PoE2: всё, что положено кнопкой «В пул», по классам; переименование и удаление. */
export function Poe2PoolDialog({ onClose }: { onClose: () => void }) {
  const entries = usePoe2Pool((s) => s.entries);
  const clear = usePoe2Pool((s) => s.clear);
  const [confirmClear, setConfirmClear] = useState(false);
  const groups = useMemo(() => {
    const map = new Map<string, { label: string; entries: Poe2PoolEntry[] }>();
    for (const e of entries) {
      const g = map.get(e.classKey) ?? { label: e.classLabel, entries: [] };
      g.entries.push(e);
      map.set(e.classKey, g);
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "ru"));
  }, [entries]);

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Пул предметов"
      description="Предметы PoE 2, с которыми сравниваются находки того же класса. Хранятся на этом компьютере."
      className="w-140"
      footer={
        <>
          {entries.length > 0 &&
            (confirmClear ? (
              <Button
                variant="danger-ghost"
                onClick={() => {
                  clear();
                  setConfirmClear(false);
                }}
              >
                Точно очистить?
              </Button>
            ) : (
              <Button variant="danger-ghost" onClick={() => setConfirmClear(true)}>
                Очистить пул
              </Button>
            ))}
          <Button onClick={onClose}>Закрыть</Button>
        </>
      }
    >
      {groups.length === 0 ? (
        <p className="text-body text-text-secondary">Пул пуст. Поймайте предмет, который можно надеть, и нажмите «В пул» в Price check или в оверлее.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((g) => (
            <section key={g.label}>
              <h4 className="text-caption font-semibold tracking-wide text-text-secondary uppercase">
                {g.label} · {g.entries.length}
              </h4>
              <ul className="divide-y divide-border-subtle">
                {g.entries.map((e) => (
                  <EntryRow key={e.id} entry={e} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}
