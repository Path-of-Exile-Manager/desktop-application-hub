import { RotateCcw, Timer } from "lucide-react";
import { Card, StatusBadge, type Status } from "@/design-system";
import { adminCall, adminGet, path, useAdminQuery } from "../api";
import type { AdminSection } from "../sections";
import { ActionButton, fmtAgo, fmtDateTime, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Задачи воркера»: последний запуск каждой задачи (job_runs) и «Перезапустить» — воркер запустит её
// на ближайшем тике (раньше это делали SQL-ом после каждого релиза).

type Job = { name: string; lastStartedAt: string | null; lastFinishedAt: string | null; lastStatus: "RUNNING" | "SUCCEEDED" | "FAILED" | null; lastError: string | null };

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

function JobsSection() {
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<Job[]>("/v1/jobs"), "jobs");
  const failed = data?.filter((j) => j.lastStatus === "FAILED").length ?? 0;
  return (
    <>
      <SectionHeader
        title="Задачи воркера"
        description={data ? `${data.length} задач${failed ? ` · с ошибкой: ${failed}` : ""} · «Перезапустить» — воркер запустит задачу в течение минуты` : undefined}
        actions={<ReloadButton onClick={reload} loading={loading} />}
      />
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows />
      ) : (
        <Card>
          <ul className="flex flex-col">
            {[...data]
              .sort((a, b) => (a.lastStatus === "FAILED" ? 0 : 1) - (b.lastStatus === "FAILED" ? 0 : 1) || a.name.localeCompare(b.name))
              .map((job) => {
                const st = job.lastStatus ? STATUS[job.lastStatus] : null;
                const took = duration(job);
                return (
                  <li key={job.name} className="flex items-start gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-body text-text-primary">{job.name}</span>
                        {st ? <StatusBadge status={st.status}>{st.label}</StatusBadge> : <StatusBadge status="info">не запускалась</StatusBadge>}
                      </span>
                      <span className="text-caption text-text-secondary" title={fmtDateTime(job.lastStartedAt)}>
                        запуск {fmtAgo(job.lastStartedAt)}
                        {took && ` · заняла ${took}`}
                      </span>
                      {job.lastError && job.lastStatus === "FAILED" && <span className="text-label break-words text-status-danger-fg">{job.lastError}</span>}
                    </div>
                    <ActionButton
                      label="Перезапустить"
                      icon={RotateCcw}
                      variant="ghost"
                      disabled={job.lastStatus === "RUNNING"}
                      action={() => adminCall("POST", path("/v1/jobs", job.name, "restart"))}
                      success={`${job.name}: запустится в течение минуты`}
                      onDone={reload}
                    />
                  </li>
                );
              })}
          </ul>
        </Card>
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
