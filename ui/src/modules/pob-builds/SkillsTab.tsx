import { useMemo, useState } from "react";
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Gem, Info } from "lucide-react";
import { Badge, Button, Card, CardHeader, CardSection, cx, Dialog, EmptyState, ItemIcon, MarketPrice, Tooltip } from "@/design-system";
import { iconUrl } from "@/app/dataset";
import type { PobBuild } from "@/generated/PobBuild";
import type { PobStageRow } from "@/generated/PobStageRow";
import type { Poe2GemDetails } from "@/generated/Poe2GemDetails";
import type { RowPrice } from "@/generated/RowPrice";
import type { SpecOverride } from "@/components/trade/spec";
import { isSupport, plural } from "./gemLayout";
import { rowName, rowPrice, StageRow } from "./StageRows";

// Вкладка «Камни» сборки PoE 2: в PoE2 поддержки вставляются в сам камень умения, а не в
// гнёзда предметов, поэтому вместо куклы — список умений. Строка — связка PoB: главный камень,
// иконки его поддержек и цена связки; нажатие раскрывает камни с ценами, «Подробнее» —
// окно умения с описанием из справочника (RePoE, по-английски).

type Props = {
  build: PobBuild;
  rows: PobStageRow[];
  skillSet: number;
  league: string | null;
  manual: Record<string, number>;
  onManual: (key: string, value: number | null) => Promise<void>;
  overrides: Record<string, SpecOverride>;
  onOpen: (row: PobStageRow) => void;
  market?: Record<string, RowPrice>;
};

type Skill = {
  /** Номер связки (с 0) в наборе камней. */
  index: number;
  label: string | null;
  enabled: boolean;
  /** Первый камень не-поддержка; нет — связка из одних поддержек. */
  main: PobStageRow | null;
  /** Остальные умения связки (под мета-камнем). */
  actives: PobStageRow[];
  supports: PobStageRow[];
};

type RowContext = Pick<Props, "league" | "manual" | "onManual" | "overrides" | "onOpen" | "market">;

const TYPE_LABEL: Record<Poe2GemDetails["type"], string> = { ACTIVE: "умение", SPIRIT: "постоянное умение", SUPPORT: "поддержка", UNKNOWN: "камень" };

function skillsOf(build: PobBuild, rows: PobStageRow[], skillSet: number): Skill[] {
  const groups = build.skillSets[skillSet]?.groups ?? [];
  const byGroup = new Map<number, PobStageRow[]>();
  for (const r of rows) if (r.gem) byGroup.set(r.gem.group, [...(byGroup.get(r.gem.group) ?? []), r]);
  return [...byGroup.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, list]) => {
      const g = groups[index];
      const actives = list.filter((r) => !isSupport(r));
      return { index, label: g?.label?.trim() || null, enabled: g?.enabled ?? true, main: actives[0] ?? null, actives: actives.slice(1), supports: list.filter(isSupport) };
    });
}

const skillRows = (s: Skill) => [...(s.main ? [s.main] : []), ...s.actives, ...s.supports];
const skillTitle = (s: Skill) => (s.main ? rowName(s.main) : (s.label ?? `Связка ${s.index + 1}`));

/** Сумма связки по строкам, входящим в этап, и сколько из них без цены. */
function skillTotal(s: Skill, manual: Record<string, number>, market?: Record<string, RowPrice>) {
  let total = 0;
  let unpriced = 0;
  for (const r of skillRows(s)) {
    if (!r.counted) continue;
    const p = rowPrice(r, manual, market?.[r.key]);
    if (p === null) unpriced++;
    else total += p;
  }
  return { total, unpriced };
}

function gemMeta(row: PobStageRow): string {
  const gem = row.gem!.gem;
  const info = row.poe2Gem;
  return [
    `${gem.level}/${gem.quality}`,
    info ? TYPE_LABEL[info.type] : isSupport(row) ? "поддержка" : "умение",
    info?.spirit ? `дух ${info.spirit}` : null,
    info?.lineage ? "родословная" : null,
    gem.corrupted ? "осквернён" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Подпись строки камня в раскрытой связке вместо номера связки: дух, родословная. */
const gemExtras = (row: PobStageRow) =>
  [row.poe2Gem?.spirit ? `дух ${row.poe2Gem.spirit}` : null, row.poe2Gem?.lineage ? "родословная" : null].filter(Boolean).join(" · ");

function GemImage({ row, className }: { row: PobStageRow; className?: string }) {
  const src = iconUrl(row.catalogItem?.iconSha256);
  return src ? <img src={src} alt="" className={cx("object-contain", className)} /> : <Gem aria-hidden className={cx("text-game-rarity-gem", className)} />;
}

export function SkillsTab({ build, rows, skillSet, ...ctx }: Props) {
  const skills = useMemo(() => skillsOf(build, rows, skillSet), [build, rows, skillSet]);
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [details, setDetails] = useState<number | null>(null);
  const shown = details === null ? null : (skills.find((s) => s.index === details) ?? null);

  if (skills.length === 0) return <EmptyState icon={Info} title="В наборе камней пусто" className="flex-1" />;

  const toggle = (index: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(index)) next.add(index);
      return next;
    });
  const supports = skills.reduce((n, s) => n + s.supports.length, 0);
  const allOpen = open.size === skills.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 pt-3 pb-3">
      <div className="flex shrink-0 items-center gap-3 text-label text-text-secondary">
        <span>
          {skills.length} {plural(skills.length, "связка", "связки", "связок")} · {supports} {plural(supports, "поддержка", "поддержки", "поддержек")}
        </span>
        <Button variant="ghost" icon={allOpen ? ChevronsDownUp : ChevronsUpDown} className="ml-auto" onClick={() => setOpen(allOpen ? new Set() : new Set(skills.map((s) => s.index)))}>
          {allOpen ? "Свернуть все" : "Развернуть все"}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul className="flex flex-col">
          {skills.map((s) => (
            <SkillItem key={s.index} skill={s} open={open.has(s.index)} onToggle={() => toggle(s.index)} onDetails={() => setDetails(s.index)} {...ctx} />
          ))}
        </ul>
      </div>
      {shown && <SkillDialog skill={shown} onClose={() => setDetails(null)} {...ctx} />}
    </div>
  );
}

function SkillItem({ skill, open, onToggle, onDetails, ...ctx }: RowContext & { skill: Skill; open: boolean; onToggle: () => void; onDetails: () => void }) {
  const { total, unpriced } = skillTotal(skill, ctx.manual, ctx.market);
  const main = skill.main;
  const children = [...skill.actives, ...skill.supports];
  const title = skillTitle(skill);
  return (
    <li className={cx("border-b border-border-subtle last:border-b-0", !skill.enabled && "opacity-50")}>
      <div className="flex h-15 items-center gap-3 px-1">
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`${title}: ${open ? "свернуть" : "показать"} камни связки`} className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 text-left">
          <ChevronRight size={16} aria-hidden className={cx("shrink-0 text-text-muted transition-transform", open && "rotate-90")} />
          {main ? <ItemIcon variant="thumb" size={[4, 4]} src={iconUrl(main.catalogItem?.iconSha256)} alt={title} /> : <Gem aria-hidden className="size-11 shrink-0 p-2 text-text-muted" />}
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-body font-medium text-game-rarity-gem">
              {title}
              {!skill.enabled && <span className="ml-2 text-label font-normal text-text-muted">выключена в PoB</span>}
            </span>
            <span className="truncate text-label text-text-secondary">
              {[main ? gemMeta(main) : "без умения", skill.label && main ? skill.label : null, `${skill.supports.length} ${plural(skill.supports.length, "поддержка", "поддержки", "поддержек")}`]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {children.map((r) => (
              <Tooltip key={r.key} content={`${rowName(r)} · ${gemMeta(r)}`}>
                <span className={cx("flex size-8 items-center justify-center rounded-md border border-border-subtle bg-bg-app p-0.5", !r.counted && "opacity-50")}>
                  <GemImage row={r} className="size-full" />
                </span>
              </Tooltip>
            ))}
          </span>
          <span className="flex w-36 shrink-0 flex-col items-end">
            {total > 0 ? <MarketPrice chaos={total} size="md" layout="stack" conversionClassName="text-caption" className="items-end" /> : <span className="text-label text-text-muted">нет цены</span>}
            {total > 0 && unpriced > 0 && <span className="text-caption text-text-muted">без цены: {unpriced}</span>}
          </span>
        </button>
        <Button variant="ghost" icon={Info} onClick={onDetails}>
          Подробнее
        </Button>
      </div>
      {open && (
        <ul className="mb-2 ml-8 flex flex-col border-l border-border-subtle pl-3">
          {skillRows(skill).map((r) => (
            <GemRow key={r.key} row={r} {...ctx} />
          ))}
        </ul>
      )}
    </li>
  );
}

function GemRow({ row, league, manual, onManual, overrides, onOpen, market }: RowContext & { row: PobStageRow }) {
  return (
    <StageRow
      row={row}
      league={league}
      manual={manual[row.key] ?? null}
      onManual={(v) => onManual(row.key, v)}
      override={overrides[row.key]}
      onOpen={() => onOpen(row)}
      context={gemExtras(row)}
      market={market?.[row.key]}
    />
  );
}

function SkillDialog({ skill, onClose, ...ctx }: RowContext & { skill: Skill; onClose: () => void }) {
  const { total, unpriced } = skillTotal(skill, ctx.manual, ctx.market);
  const main = skill.main;
  const title = skillTitle(skill);
  const info = main?.poe2Gem ?? null;
  const ru = main?.catalogItem?.name.ru;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={[main ? gemMeta(main) : "связка без умения", skill.label ?? `связка ${skill.index + 1}`, skill.enabled ? null : "выключена в PoB"].filter(Boolean).join(" · ")}
      className="max-h-[92vh] w-300"
      footer={<Button onClick={onClose}>Закрыть</Button>}
    >
      <div className="flex flex-col gap-4">
        {main && (
          <Card>
            <CardSection className="flex items-start gap-4">
              <ItemIcon variant="thumb" size={[4, 4]} src={iconUrl(main.catalogItem?.iconSha256)} alt={title} />
              <div className="flex min-w-0 flex-col gap-1.5">
                <p className="text-body-lg font-semibold text-game-rarity-gem">{title}</p>
                {ru && ru !== title && <p className="text-label text-text-secondary">{ru}</p>}
                <GemFacts info={info} />
                {info?.description && <p className="text-body text-text-primary">{info.description}</p>}
                <StatLines lines={info?.stats ?? []} />
                {!info && <p className="text-label text-text-muted">Описания камня нет в справочнике.</p>}
              </div>
            </CardSection>
          </Card>
        )}
        <Card>
          <CardHeader
            title="Камни связки"
            aside={
              <span className="flex items-center gap-2 text-label text-text-secondary">
                {unpriced > 0 && <span>без цены: {unpriced}</span>}
                <MarketPrice chaos={total} size="md" conversionClassName="text-label" />
              </span>
            }
          />
          <ul className="flex flex-col px-3">
            {skillRows(skill).map((r) => (
              <GemRow key={r.key} row={r} {...ctx} />
            ))}
          </ul>
        </Card>
        {[...skill.actives, ...skill.supports].length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            {[...skill.actives, ...skill.supports].map((r) => (
              <Card key={r.key} className={cx(!r.counted && "opacity-60")}>
                <CardSection className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-bg-app p-0.5">
                    <GemImage row={r} className="size-full" />
                  </span>
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="font-medium text-game-rarity-gem">{rowName(r)}</p>
                    {r.catalogItem?.name.ru && r.catalogItem.name.ru !== rowName(r) && <p className="text-label text-text-secondary">{r.catalogItem.name.ru}</p>}
                    <GemFacts info={r.poe2Gem} row={r} />
                    {r.poe2Gem?.description && <p className="text-label text-text-primary">{r.poe2Gem.description}</p>}
                    <StatLines lines={r.poe2Gem?.stats ?? []} />
                    {!r.counted && <p className="text-label text-text-muted">выключен в PoB</p>}
                  </div>
                </CardSection>
              </Card>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Значки камня: тип, родословная, дух, ступень, стоимость, теги. */
function GemFacts({ info, row }: { info: Poe2GemDetails | null; row?: PobStageRow }) {
  if (!info) return row ? <p className="text-label text-text-secondary">{gemMeta(row)}</p> : null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge tone="muted">{TYPE_LABEL[info.type]}</Badge>
      {info.lineage && <Badge tone="muted">родословная</Badge>}
      {info.spirit !== null && <Badge tone="muted">дух {info.spirit}</Badge>}
      {info.tier > 0 && <Badge tone="muted">ступень {info.tier}</Badge>}
      {info.costMultiplier !== null && info.costMultiplier !== 100 && <Badge tone="muted">стоимость ×{info.costMultiplier / 100}</Badge>}
      {row && <span className="text-label text-text-secondary">{gemMeta(row)}</span>}
      {info.tags.length > 0 && <span className="font-mono text-caption text-text-secondary">{info.tags.join(" · ")}</span>}
    </div>
  );
}

function StatLines({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-label text-game-rarity-magic">
      {lines.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}
