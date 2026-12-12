import { useState } from "react";
import { House, RotateCcw, Timer } from "lucide-react";
import { Badge, Card, cx, SegmentedControl, StatusBadge, Tooltip, type Status } from "@/design-system";
import { GAME_LABEL, type Game } from "@/app/current-game";
import { adminCall, adminGet, path, useAdminQuery } from "../api";
import type { AdminSection } from "../sections";
import { ActionButton, fmtAgo, fmtDateTime, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Задачи воркера»: последний запуск каждой задачи (job_runs) и «Перезапустить» — воркер запустит её
// на ближайшем тике (раньше это делали SQL-ом после каждого релиза). Домашние задачи (`homeOnly`:
// сайт торговли GGG не отвечает серверу) на проде не запускаются — они ниже, серым, без ошибок.

type Job = {
  name: string;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastStatus: "RUNNING" | "SUCCEEDED" | "FAILED" | null;
  lastError: string | null;
  /** Старый api-admin поля не отдаёт. */
  homeOnly?: boolean;
};

type GameFilter = "all" | Game;

/** Задачи без префикса `poe2-`, которые работают на обе игры: видны и в PoE 1, и в PoE 2. */
const SHARED_JOBS = new Set(["app-releases-sync", "sync-purge", "hideout-files-gc", "loot-filter-sync", "pool-contribution-ranks"]);

/** Игра задачи: `poe2-…` — PoE 2, общие — обе, остальные — PoE 1. */
function jobGames(name: string): Game[] {
  if (name.startsWith("poe2-")) return ["poe2"];
  return SHARED_JOBS.has(name) ? ["poe1", "poe2"] : ["poe1"];
}

const STATUS: Record<NonNullable<Job["lastStatus"]>, { status: Status; label: string }> = {
  RUNNING: { status: "info", label: "идёт" },
  SUCCEEDED: { status: "success", label: "успешно" },
  FAILED: { status: "danger", label: "ошибка" },
};

function duration(job: Job): string | null {
  if (!job.lastStartedAt || !job.lastFinishedAt) return null;
  const s = Math.round((Date.parse(job.lastFinishedAt) - Date.parse(job.lastStartedAt)) / 1000);
  if (s < 0) return null;
  return s < 60 ? `${s} с` : `${Math.floor(s / 60)} мин ${s % 60} с`;
}

function JobRow({ job, onDone }: { job: Job; onDone: () => void }) {
  const st = job.lastStatus ? STATUS[job.lastStatus] : null;
  const took = duration(job);
  const home = job.homeOnly === true;
  return (
    <li className="flex items-start gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <span className={cx("font-mono text-body", home ? "text-text-secondary" : "text-text-primary")}>{job.name}</span>
          {home ? (
            <Tooltip content="Сайт торговли GGG не отвечает серверу — эта задача запускается с домашней машины">
              <Badge tone="muted">
                <House aria-hidden className="size-3" />
                из дома
              </Badge>
            </Tooltip>
          ) : st ? (
            <StatusBadge status={st.status}>{st.label}</StatusBadge>
          ) : (
            <StatusBadge status="info">не запускалась</StatusBadge>
          )}
        </span>
        <span className="text-caption text-text-secondary" title={fmtDateTime(job.lastStartedAt)}>
          {job.lastStartedAt ? `запуск ${fmtAgo(job.lastStartedAt)}` : "ещё не запускалась"}
          {took && ` · заняла ${took}`}
          {home && job.lastStatus === "SUCCEEDED" && " · успешно"}
        </span>
        {!home && job.lastError && job.lastStatus === "FAILED" && <span className="text-label break-words text-status-danger-fg">{job.lastError}</span>}
      </div>
      {!home && (
        <ActionButton
          label="Перезапустить"
          icon={RotateCcw}
          variant="ghost"
          disabled={job.lastStatus === "RUNNING"}
          action={() => adminCall("POST", path("/v1/jobs", job.name, "restart"))}
          success={`${job.name}: запустится в течение минуты`}
          onDone={onDone}
        />
      )}
    </li>
  );
}

function JobsSection() {
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<Job[]>("/v1/jobs"), "jobs");
  const [game, setGame] = useState<GameFilter>("all");
  const shown = (data ?? []).filter((j) => game === "all" || jobGames(j.name).includes(game));
  const server = shown.filter((j) => !j.homeOnly);
  const home = shown.filter((j) => j.homeOnly);
  const failed = server.filter((j) => j.lastStatus === "FAILED").length;
  return (
    <>
      <SectionHeader
        title="Задачи воркера"
        description={data ? `${server.length} задач${failed ? ` · с ошибкой: ${failed}` : ""} · «Перезапустить» — воркер запустит задачу в течение минуты` : undefined}
        actions={
          <>
            <SegmentedControl<GameFilter>
              aria-label="Игра"
              value={game}
              onValueChange={setGame}
              options={[
                { value: "all", label: "Все" },
                { value: "poe1", label: GAME_LABEL.poe1 },
                { value: "poe2", label: GAME_LABEL.poe2 },
              ]}
            />
            <ReloadButton onClick={reload} loading={loading} />
          </>
        }
      />
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows />
      ) : (
        <>
          <Card>
            <ul className="flex flex-col">
              {[...server]
                .sort((a, b) => (a.lastStatus === "FAILED" ? 0 : 1) - (b.lastStatus === "FAILED" ? 0 : 1) || a.name.localeCompare(b.name))
                .map((job) => (
                  <JobRow key={job.name} job={job} onDone={reload} />
                ))}
            </ul>
          </Card>
          {home.length > 0 && (
            <Card>
              <p className="border-b border-border-subtle px-4 py-2.5 text-label text-text-secondary">
                Из дома — сайт торговли GGG не отвечает серверу. Запускайте воркер на своём компьютере с базой прода.
              </p>
              <ul className="flex flex-col">
                {[...home]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((job) => (
                    <JobRow key={job.name} job={job} onDone={reload} />
                  ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </>
  );
}

export const section: AdminSection = {
  id: "jobs",
  label: "Задачи воркера",
  icon: Timer,
  order: 10,
  permission: "jobs.manage",
  keywords: "воркер worker job_runs перезапуск синхронизация",
  component: JobsSection,
};
