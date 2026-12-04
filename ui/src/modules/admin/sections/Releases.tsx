import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Filter, PackageCheck, PackageOpen } from "lucide-react";
import { Badge, Button, Card, CardHeader, Dialog, EmptyState, IconButton, SegmentedControl, StatusBadge, Switch, toast } from "@/design-system";
import { openLink, ReleaseNotes } from "@/app/release-notes";
import { adminCall, adminGet, path, runAction, useAdminQuery } from "../api";
import type { AdminSection } from "../sections";
import { fmtAgo, fmtDate, fmtDateTime, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Релизы»: флаги релизов приложения (задержать — апдейтер его не предложит, обязательный — старые
// версии должны обновиться) и задержка релизов лут-фильтра NeverSink. api-hub кэширует релизы минуту.

type AppRelease = {
  id: string;
  version: string;
  platform: string;
  url: string;
  releaseUrl: string;
  notes: string;
  publishedAt: string;
  held: boolean;
  mandatory: boolean;
};

type Game = "poe1" | "poe2";
type FilterRelease = { id: number; version: string; name: string; publishedAt: string; styles: number; files: number; held: boolean };

const PLATFORM: Record<string, string> = { WINDOWS_X86_64: "Windows x64" };
const PAGE = 5;

/** Переключатель с подтверждением: сначала диалог, потом запрос, тост и `onDone`. */
function ConfirmSwitch({
  checked,
  label,
  confirm,
  action,
  success,
  onDone,
}: {
  checked: boolean;
  label: string;
  confirm: (next: boolean) => { title: string; description: ReactNode; confirmLabel: string; danger?: boolean };
  action: (next: boolean) => Promise<unknown>;
  success: (next: boolean) => string;
  onDone: () => void;
}) {
  const [pending, setPending] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = pending === null ? null : confirm(pending);
  const run = async () => {
    if (pending === null) return;
    setBusy(true);
    const ok = await runAction(() => action(pending), success(pending), toast);
    setBusy(false);
    setPending(null);
    if (ok) onDone();
  };
  return (
    <>
      <Switch checked={checked} onCheckedChange={setPending} label={label} disabled={busy} />
      <Dialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={dialog?.title ?? ""}
        description={dialog?.description}
        footer={
          <>
            <Button onClick={() => setPending(null)}>Отмена</Button>
            <Button variant={dialog?.danger ? "danger-ghost" : "primary"} disabled={busy} onClick={() => void run()}>
              {dialog?.confirmLabel}
            </Button>
          </>
        }
      />
    </>
  );
}

function MoreButton({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (shown >= total) return null;
  return (
    <div className="flex justify-center border-t border-border-subtle py-1.5">
      <Button variant="ghost" onClick={onMore}>
        Показать ещё · {total - shown}
      </Button>
    </div>
  );
}

function AppReleaseRow({ release, latest, onDone }: { release: AppRelease; latest: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const v = release.version;
  const patch = (body: { held?: boolean; mandatory?: boolean }) => adminCall("PATCH", path("/v1/app-releases", release.id), { body });
  return (
    <li className="flex flex-col gap-2 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-body font-semibold text-text-primary">{v}</span>
            <Badge tone="muted">{PLATFORM[release.platform] ?? release.platform}</Badge>
            {latest && <StatusBadge status="info">последний</StatusBadge>}
            {release.held && <StatusBadge status="warning">задержан</StatusBadge>}
            {release.mandatory && <StatusBadge status="danger">обязательный</StatusBadge>}
          </span>
          <span className="text-caption text-text-secondary" title={fmtDateTime(release.publishedAt)}>
            {fmtDate(release.publishedAt)} · {fmtAgo(release.publishedAt)}
          </span>
        </div>
        <span className="flex items-center gap-1">
          <Button variant="ghost" icon={open ? ChevronDown : ChevronRight} aria-expanded={open} className="h-7 px-2 text-label" onClick={() => setOpen((o) => !o)}>
            Что нового
          </Button>
          <IconButton icon={ExternalLink} label="Открыть на GitHub" className="size-7" onClick={() => openLink(release.releaseUrl)} />
        </span>
        <ConfirmSwitch
          checked={release.held}
          label="Задержать"
          confirm={(held) =>
            held
              ? { title: `Задержать ${v}?`, description: "Приложения перестанут получать это обновление (в течение минуты).", confirmLabel: "Задержать", danger: true }
              : { title: `Выпустить ${v}?`, description: "Обновление снова будут предлагать приложениям.", confirmLabel: "Выпустить" }
          }
          action={(held) => patch({ held })}
          success={(held) => (held ? `${v} задержан` : `${v} снова предлагается`)}
          onDone={onDone}
        />
        <ConfirmSwitch
          checked={release.mandatory}
          label="Обязательный"
          confirm={(mandatory) =>
            mandatory
              ? { title: `Сделать ${v} обязательным?`, description: "Версии старше придётся обновиться, прежде чем ими пользоваться.", confirmLabel: "Сделать обязательным", danger: true }
              : { title: `Снять обязательность с ${v}?`, description: "Старые версии снова смогут работать без обновления.", confirmLabel: "Снять" }
          }
          action={(mandatory) => patch({ mandatory })}
          success={(mandatory) => (mandatory ? `${v} теперь обязательный` : `${v} больше не обязательный`)}
          onDone={onDone}
        />
      </div>
      {open && (
        <div className="rounded-md bg-bg-app px-4 py-3">
          <ReleaseNotes notes={release.notes} />
        </div>
      )}
    </li>
  );
}

function AppReleases() {
  const [shown, setShown] = useState(PAGE);
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<AppRelease[]>("/v1/app-releases"), "app-releases");
  return (
    <Card>
      <CardHeader title="Приложение" aside={<ReloadButton onClick={reload} loading={loading} />} />
      {error && (
        <div className="p-4">
          <LoadError error={error} onRetry={reload} />
        </div>
      )}
      {!data ? (
        !error && (
          <div className="p-4">
            <LoadingRows rows={3} />
          </div>
        )
      ) : data.length === 0 ? (
        <EmptyState icon={PackageOpen} title="Релизов пока нет">
          Воркер ещё не забрал их с GitHub (задача app-releases-sync).
        </EmptyState>
      ) : (
        <>
          <ul className="flex flex-col">
            {data.slice(0, shown).map((release, i) => (
              <AppReleaseRow key={release.id} release={release} latest={i === 0} onDone={reload} />
            ))}
          </ul>
          <MoreButton shown={shown} total={data.length} onMore={() => setShown((s) => s + PAGE)} />
        </>
      )}
    </Card>
  );
}

function LootFilterReleases() {
  const [game, setGame] = useState<Game>("poe1");
  // Своё состояние на игру: строки другой игры не мелькают, пока грузится выбранная.
  return <LootFilterList key={game} game={game} onGame={setGame} />;
}

function LootFilterList({ game, onGame }: { game: Game; onGame: (game: Game) => void }) {
  const [shown, setShown] = useState(PAGE);
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<{ releases: FilterRelease[] }>(path("/v1/loot-filter", game)), `loot-filter:${game}`);
  const releases = data?.releases;
  return (
    <Card>
      <CardHeader
        title="Лут-фильтр NeverSink"
        aside={
          <>
            <SegmentedControl
              aria-label="Игра"
              value={game}
              onValueChange={onGame}
              options={[
                { value: "poe1", label: "PoE 1" },
                { value: "poe2", label: "PoE 2" },
              ]}
            />
            <ReloadButton onClick={reload} loading={loading} />
          </>
        }
      />
      {error && (
        <div className="p-4">
          <LoadError error={error} onRetry={reload} />
        </div>
      )}
      {!releases ? (
        !error && (
          <div className="p-4">
            <LoadingRows rows={3} />
          </div>
        )
      ) : releases.length === 0 ? (
        <EmptyState icon={Filter} title="Релизов фильтра нет">
          Воркер ещё не забрал их с GitHub.
        </EmptyState>
      ) : (
        <>
          <ul className="flex flex-col">
            {releases.slice(0, shown).map((r, i) => (
              <li key={r.id} className="flex items-center gap-5 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-body font-semibold text-text-primary">{r.version}</span>
                    {r.name && r.name !== r.version && <span className="truncate text-label text-text-secondary">{r.name}</span>}
                    {i === 0 && <StatusBadge status="info">последний</StatusBadge>}
                    {r.held && <StatusBadge status="warning">задержан</StatusBadge>}
                  </span>
                  <span className="text-caption text-text-secondary" title={fmtDateTime(r.publishedAt)}>
                    {fmtDate(r.publishedAt)} · стилей {r.styles} · файлов {r.files}
                  </span>
                </div>
                <ConfirmSwitch
                  checked={r.held}
                  label="Задержать"
                  confirm={(held) =>
                    held
                      ? { title: `Задержать фильтр ${r.version}?`, description: "Приложения останутся на предыдущем релизе.", confirmLabel: "Задержать", danger: true }
                      : { title: `Выпустить фильтр ${r.version}?`, description: "Приложения скачают его при следующей проверке.", confirmLabel: "Выпустить" }
                  }
                  action={(held) => adminCall("PUT", path("/v1/loot-filter", game, r.id, "held"), { body: { held } })}
                  success={(held) => (held ? `Фильтр ${r.version} задержан` : `Фильтр ${r.version} выпущен`)}
                  onDone={reload}
                />
              </li>
            ))}
          </ul>
          <MoreButton shown={shown} total={releases.length} onMore={() => setShown((s) => s + PAGE)} />
        </>
      )}
    </Card>
  );
}

function ReleasesSection() {
  return (
    <>
      <SectionHeader title="Релизы" description="Задержанный релиз не предлагается приложениям · изменения доходят за минуту" />
      <AppReleases />
      <LootFilterReleases />
    </>
  );
}

export const section: AdminSection = {
  id: "releases",
  label: "Релизы",
  icon: PackageCheck,
  order: 40,
  permission: "app_releases.manage",
  keywords: "обновления версии релиз лут-фильтр neversink задержать обязательный",
  component: ReleasesSection,
};
