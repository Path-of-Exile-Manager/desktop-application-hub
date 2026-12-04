import type { ReactNode } from "react";
import { Gauge, House, ListChecks, PackageCheck, Search, Unlink, Users, type LucideIcon } from "lucide-react";
import { Badge, Card, cx } from "@/design-system";
import { adminGet, useAdminQuery } from "../api";
import type { AdminSection } from "../sections";
import { useAdminSettings } from "../store";
import { fmtDate, fmtNumber, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Сводка» — главная админки: счётчики и проблемы одним запросом (GET /v1/overview).

type Overview = {
  users: { total: number; newLast7Days: number; blocked: number };
  pool: { searchesToday: number; searchesLast7Days: number; contributorsLast7Days: number };
  /** `failed`/`running` — без домашних задач; `homeOnly` — нет у старого api-admin. */
  jobs: { total: number; failed: number; running: number; homeOnly?: number };
  priceUnmatched: { open: number };
  appRelease: { latestVersion: string; publishedAt: string; held: boolean; mandatory: boolean } | null;
  hideouts: { sharedPoe1: number; sharedPoe2: number; hiddenPoe1: number; hiddenPoe2: number };
};

function Tile({
  icon: Icon,
  title,
  value,
  lines,
  tone,
  to,
}: {
  icon: LucideIcon;
  title: string;
  value: string;
  lines: ReactNode[];
  tone?: "warning" | "danger";
  to?: string;
}) {
  const setSection = useAdminSettings((s) => s.setSection);
  const Tag = to ? "button" : "div";
  return (
    <Card className={cx(tone === "danger" && "border-status-danger-border", tone === "warning" && "border-status-warning-border")}>
      <Tag
        {...(to ? { type: "button" as const, onClick: () => setSection(to) } : {})}
        className={cx("flex flex-col gap-1.5 rounded-lg px-4 py-3.5 text-left", to && "transition-colors hover:bg-bg-hover")}
      >
        <span className="flex items-center gap-2 text-label text-text-secondary">
          <Icon aria-hidden className={cx("size-4", tone === "danger" ? "text-status-danger-fg" : tone === "warning" ? "text-status-warning-fg" : "text-icon-accent")} />
          {title}
        </span>
        <span className="text-title font-semibold text-text-primary">{value}</span>
        {lines.map((line, i) => (
          <span key={i} className="text-label text-text-secondary">
            {line}
          </span>
        ))}
      </Tag>
    </Card>
  );
}

function OverviewSection() {
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<Overview>("/v1/overview"), "overview");
  return (
    <>
      <SectionHeader title="Сводка" description="Как дела у PoE | Manager прямо сейчас" actions={<ReloadButton onClick={reload} loading={loading} />} />
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows rows={4} />
      ) : (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
          <Tile
            icon={Users}
            title="Пользователи"
            value={fmtNumber(data.users.total)}
            lines={[`+${fmtNumber(data.users.newLast7Days)} за 7 дней`, data.users.blocked ? `заблокировано: ${fmtNumber(data.users.blocked)}` : "заблокированных нет"]}
            to="users"
          />
          <Tile
            icon={Search}
            title="Пул поисков"
            value={fmtNumber(data.pool.searchesToday)}
            lines={[`сегодня · за 7 дней ${fmtNumber(data.pool.searchesLast7Days)}`, `помогали: ${fmtNumber(data.pool.contributorsLast7Days)}`]}
            to="build-market"
          />
          <Tile
            icon={ListChecks}
            title="Задачи воркера"
            value={data.jobs.failed ? `${data.jobs.failed} с ошибкой` : "Всё в порядке"}
            tone={data.jobs.failed ? "danger" : undefined}
            lines={[`всего ${data.jobs.total} · сейчас идут ${data.jobs.running}${data.jobs.homeOnly ? ` · из дома ${data.jobs.homeOnly}` : ""}`]}
            to="jobs"
          />
          <Tile
            icon={Unlink}
            title="Несопоставленные строки"
            value={fmtNumber(data.priceUnmatched.open)}
            tone={data.priceUnmatched.open > 0 ? "warning" : undefined}
            lines={["строки цен без предмета в справочнике"]}
            to="unmatched"
          />
          <Tile
            icon={PackageCheck}
            title="Последний релиз"
            value={data.appRelease?.latestVersion ?? "—"}
            lines={[
              data.appRelease ? (
                <span className="flex flex-wrap items-center gap-1.5">
                  {fmtDate(data.appRelease.publishedAt)}
                  {data.appRelease.held && <Badge tone="muted">задержан</Badge>}
                  {data.appRelease.mandatory && <Badge tone="muted">обязательный</Badge>}
                </span>
              ) : (
                "релизов ещё нет"
              ),
            ]}
            to="releases"
          />
          <Tile
            icon={House}
            title="Общие хайдауты"
            value={fmtNumber(data.hideouts.sharedPoe1 + data.hideouts.sharedPoe2)}
            lines={[`PoE 1: ${fmtNumber(data.hideouts.sharedPoe1)} · PoE 2: ${fmtNumber(data.hideouts.sharedPoe2)}`, `скрыто: ${fmtNumber(data.hideouts.hiddenPoe1 + data.hideouts.hiddenPoe2)}`]}
            to="hideouts"
          />
        </div>
      )}
    </>
  );
}

export const section: AdminSection = { id: "overview", label: "Сводка", icon: Gauge, order: 0, keywords: "обзор статистика", component: OverviewSection };
