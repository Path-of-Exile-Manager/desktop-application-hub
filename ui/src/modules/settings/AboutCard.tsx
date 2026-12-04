import { Copy, ExternalLink, ScrollText } from "lucide-react";
import { AppLogo, Button, Card, CardHeader, CardSection, DiscordIcon, TelegramIcon, toast } from "@/design-system";
import { openChangelog } from "@/app/changelog";
import { openLink } from "@/app/release-notes";
import { APP_VERSION } from "@/app/startup";
import { useUpdater } from "@/app/updater";

// Настройки → «О приложении»: название, версия, автор и как с ним связаться (решение пользователя 04.12.2026).

const AUTHOR = "perezvonish";
const DISCORD_NICK = "perezvonish";
const TELEGRAM_NICK = "perezvonishh";

function copyDiscord() {
  navigator.clipboard.writeText(DISCORD_NICK).then(
    () => toast({ status: "success", title: "Ник скопирован", description: `${DISCORD_NICK} — найдите его в Discord через «Добавить в друзья».` }),
    () => toast({ status: "warning", title: "Не удалось скопировать", description: DISCORD_NICK }),
  );
}

export function AboutCard() {
  const version = useUpdater((u) => u.status?.currentVersion) ?? APP_VERSION;
  return (
    <Card>
      <CardHeader title="О приложении" />
      <CardSection className="flex items-center gap-3">
        <AppLogo size={40} />
        <div className="min-w-0 flex-1">
          <p className="text-body-lg font-semibold text-text-primary">PoE | Manager</p>
          <p className="text-label text-text-secondary">
            Версия {version} · автор <span className="text-text-primary">{AUTHOR}</span>
          </p>
        </div>
        <Button variant="ghost" icon={ScrollText} onClick={() => openChangelog()}>
          История изменений
        </Button>
      </CardSection>
      <CardSection className="flex flex-col gap-2">
        <p className="text-label text-text-secondary">Идеи, ошибки, вопросы — пишите:</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={copyDiscord}
            className="group flex items-center gap-3 rounded-md border border-border-subtle bg-bg-app px-3 py-2.5 text-left transition-colors hover:border-border-default hover:bg-bg-hover"
          >
            <DiscordIcon className="size-6 shrink-0 text-brand-discord" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-body font-semibold text-text-primary">{DISCORD_NICK}</span>
              <span className="text-caption text-text-secondary">Discord · скопировать ник</span>
            </span>
            <Copy aria-hidden className="size-4 shrink-0 text-icon-default opacity-0 transition-opacity group-hover:opacity-100" />
          </button>
          <button
            type="button"
            onClick={() => openLink(`https://t.me/${TELEGRAM_NICK}`)}
            className="group flex items-center gap-3 rounded-md border border-border-subtle bg-bg-app px-3 py-2.5 text-left transition-colors hover:border-border-default hover:bg-bg-hover"
          >
            <TelegramIcon className="size-6 shrink-0 text-brand-telegram" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-body font-semibold text-text-primary">@{TELEGRAM_NICK}</span>
              <span className="text-caption text-text-secondary">Telegram · написать</span>
            </span>
            <ExternalLink aria-hidden className="size-4 shrink-0 text-icon-default opacity-0 transition-opacity group-hover:opacity-100" />
          </button>
        </div>
      </CardSection>
    </Card>
  );
}
