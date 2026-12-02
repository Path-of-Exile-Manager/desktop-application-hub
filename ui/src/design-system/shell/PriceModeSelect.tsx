import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cx } from "../lib/cx";
import { menuContentClasses, menuItemClasses } from "../components/Menu";
import { CurrencyIcon, formatAmount, priceModeText, type BaseCurrency, type PriceMode } from "../game/Price";
import type { CurrencyId } from "../game/types";

const ORDER: PriceMode[] = ["auto", "chaos", "divine", "both"];

/** Валюты режима: `chaos` — базовая валюта игры. */
function modeIcons(mode: PriceMode, base: BaseCurrency): CurrencyId[] {
  switch (mode) {
    case "chaos":
      return [base];
    case "divine":
      return ["divine"];
    default:
      return [base, "divine"];
  }
}

/** Иконки валют режима; две — внахлёст. */
function ModeIcons({ mode, size, base }: { mode: PriceMode; size: number; base: BaseCurrency }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center">
      {modeIcons(mode, base).map((c, i) => (
        <CurrencyIcon key={c} currency={c} size={size} className={cx(i > 0 && "-ml-1.5")} />
      ))}
    </span>
  );
}

export type PriceModeSelectProps = {
  value: PriceMode;
  onValueChange: (mode: PriceMode) => void;
  /** Курс divine текущей лиги — строка внизу меню; без курса цены показываются в базовой валюте. */
  divineChaos?: number | null;
  /** Базовая валюта игры: chaos (PoE1) или exalted (PoE2). */
  base?: BaseCurrency;
};

/** Выбор валюты цен (components.md, п. 17а): кнопка 28 как у выбора лиги; меню режимов с пояснением и курсом. */
export function PriceModeSelect({ value, onValueChange, divineChaos, base = "chaos" }: PriceModeSelectProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={`Валюта цен: ${priceModeText(value, base).label}`}
        className={cx(
          "flex h-7 shrink-0 items-center gap-2 rounded-md border border-border-default bg-bg-raised px-2.5",
          "text-label font-medium whitespace-nowrap text-text-primary transition-colors hover:bg-bg-hover",
        )}
      >
        <ModeIcons mode={value} size={16} base={base} />
        {priceModeText(value, base).label}
        <ChevronDown aria-hidden size={14} className="text-icon-default" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={menuContentClasses}>
          <DropdownMenu.RadioGroup value={value} onValueChange={(v) => onValueChange(v as PriceMode)}>
            {ORDER.map((mode) => (
              <DropdownMenu.RadioItem key={mode} value={mode} className={cx(menuItemClasses, "pr-2")}>
                <span className="inline-flex w-7 justify-center">
                  <ModeIcons mode={mode} size={16} base={base} />
                </span>
                <span className="flex-1">{priceModeText(mode, base).label}</span>
                <span className="text-caption text-text-muted">{priceModeText(mode, base).hint}</span>
                <span className="inline-flex w-4 justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden size={16} className="text-icon-accent" />
                  </DropdownMenu.ItemIndicator>
                </span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="mx-1 my-1.5 h-px bg-border-subtle" />
          <p className="px-2.5 pt-0.5 pb-1 font-mono text-caption text-text-secondary">
            {divineChaos ? `1 divine = ${formatAmount(divineChaos)} ${base}` : `курс divine неизвестен — цены в ${base}`}
          </p>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
