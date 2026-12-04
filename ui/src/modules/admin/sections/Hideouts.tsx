import { useEffect, useState } from "react";
import { Download, Eye, EyeOff, House, Trash2 } from "lucide-react";
import { Card, EmptyState, Pagination, SearchInput, SegmentedControl, StatusBadge } from "@/design-system";
import { adminCall, adminGet, path, useAdminQuery } from "../api";
import { GAME_LABEL } from "@/app/current-game";
import { GameToggle, useCan, useSectionGame } from "../game-toggle";
import type { AdminSection } from "../sections";
import { ActionButton, fmtDate, fmtDateTime, fmtNumber, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Хайдауты» (shared/docs/hideouts.md): общий каталог хайдаутов PoE1/PoE2. Скрыть — убрать из каталога
// (у автора он останется), удалить — насовсем, файл уберёт воркер (hideout-files-gc).

type Hideout = {
  id: string;
  name: string;
  hideoutName: string;
  doodadCount: number;
  fileSize: number;
  downloads: number;
  hidden: boolean;
  author: { id: string; displayName: string };
  createdAt: string;
};

type HideoutPage = { items: Hideout[]; total: number };

type Visibility = "all" | "visible" | "hidden";

const PAGE_SIZE = 25;

const fmtSize = (bytes: number) => (bytes < 1024 ? `${bytes} Б` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} КБ` : `${(bytes / 1024 / 1024).toFixed(1)} МБ`);

function HideoutsSection() {
  const [game, setGame] = useSectionGame();
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("all");
  const [page, setPage] = useState(1);
  const canManage = useCan("hideouts.manage");

  // Поиск — после паузы в наборе, не на каждую букву.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(draft.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [draft]);

  const query = {
    search: search || undefined,
    hidden: visibility === "all" ? undefined : visibility === "hidden",
    offset: (page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  };
  const { data, error, loading, reload } = useAdminQuery(
    () => adminGet<HideoutPage>(path("/v1/hideouts", game), query),
    JSON.stringify([game, query]),
  );

  // Удалили последний на странице — вернуться на предыдущую.
  useEffect(() => {
    if (data && data.items.length === 0 && data.total > 0 && page > 1) setPage(Math.ceil(data.total / PAGE_SIZE));
  }, [data, page]);

  return (
    <>
      <SectionHeader
        title="Хайдауты"
        description={data ? `${GAME_LABEL[game]}: ${fmtNumber(data.total)} в выборке · скрытый пропадает из каталога, у автора остаётся` : undefined}
        actions={
          <>
            <GameToggle
              value={game}
              onChange={(g) => {
                setGame(g);
                setPage(1);
              }}
            />
            <ReloadButton onClick={reload} loading={loading} />
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={draft} onValueChange={setDraft} placeholder="Название, тип или автор" className="max-w-80 flex-1" />
        <SegmentedControl<Visibility>
          aria-label="Видимость"
          value={visibility}
          onValueChange={(v) => {
            setVisibility(v);
            setPage(1);
          }}
          options={[
            { value: "all", label: "Все" },
            { value: "visible", label: "В каталоге" },
            { value: "hidden", label: "Скрытые" },
          ]}
        />
      </div>
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows />
      ) : data.items.length === 0 ? (
        <Card>
          <EmptyState icon={House} title={search || visibility !== "all" ? "Ничего не нашлось" : "Общих хайдаутов пока нет"} />
        </Card>
      ) : (
        <>
          <Card>
            <ul className="flex flex-col">
              {data.items.map((h) => (
                <li key={h.id} className="flex items-center gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-body font-medium text-text-primary">{h.name}</span>
                      {h.hidden && <StatusBadge status="warning">скрыт</StatusBadge>}
                    </span>
                    <span className="truncate text-label text-text-secondary">
                      {h.hideoutName} · {h.author.displayName} · <span title={fmtDateTime(h.createdAt)}>{fmtDate(h.createdAt)}</span> · декораций: {fmtNumber(h.doodadCount)} · {fmtSize(h.fileSize)}
                    </span>
                  </div>
                  <span className="flex w-20 shrink-0 items-center justify-end gap-1.5 font-mono text-label text-text-secondary" title="Скачиваний">
                    <Download aria-hidden size={14} className="text-icon-default" />
                    {fmtNumber(h.downloads)}
                  </span>
                  {canManage && (
                    <div className="flex w-56 shrink-0 justify-end gap-1">
                      <ActionButton
                        label={h.hidden ? "Вернуть" : "Скрыть"}
                        icon={h.hidden ? Eye : EyeOff}
                        variant="ghost"
                        action={() => adminCall("PUT", path("/v1/hideouts", game, h.id, "hidden"), { body: { hidden: !h.hidden } })}
                        success={h.hidden ? `«${h.name}» снова в каталоге` : `«${h.name}» скрыт из каталога`}
                        onDone={reload}
                      />
                      <ActionButton
                        label="Удалить"
                        icon={Trash2}
                        variant="danger-ghost"
                        confirm={{
                          title: `Удалить «${h.name}»?`,
                          description: `Хайдаут ${h.author.displayName} пропадёт и из каталога, и у автора. Отменить нельзя.`,
                          danger: true,
                        }}
                        action={() => adminCall("DELETE", path("/v1/hideouts", game, h.id))}
                        success={`«${h.name}» удалён`}
                        onDone={reload}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          {data.total > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPageChange={setPage} />}
        </>
      )}
    </>
  );
}

export const section: AdminSection = {
  id: "hideouts",
  label: "Хайдауты",
  icon: House,
  order: 80,
  permission: "hideouts.manage",
  keywords: "hideout убежище каталог скрыть удалить",
  component: HideoutsSection,
};
