import { Fragment, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "../lib/cx";

/**
 * Markdown описаний релизов (GitHub) — читаемым текстом, без HTML: React-элементы из разобранных блоков,
 * чужая разметка не исполняется. Понимает заголовки, строку «**Раздел**» (подзаголовок), списки
 * (вложенные, нумерованные), цитаты, код, разделитель и в строке — **жирный**, *курсив*, `код`,
 * ~~зачёркнутый~~, [ссылки](https://…) и голые https-ссылки. Картинки и HTML-теги пропускаются.
 */
export type MarkdownProps = {
  text: string;
  /** Клик по ссылке; не задан — ссылки показываются текстом. */
  onLink?: (url: string) => void;
  /** Иконка раздела по его названию («Исправлено» → гаечный ключ); `null` — без иконки. */
  sectionIcon?: (title: string) => LucideIcon | null;
  className?: string;
};

type ListItem = { text: string; children: ListBlock | null };
type ListBlock = { kind: "list"; ordered: boolean; start: number; items: ListItem[] };
type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "section"; text: string; note?: string }
  | { kind: "paragraph"; text: string }
  | { kind: "quote"; text: string }
  | { kind: "code"; text: string }
  | { kind: "rule" }
  | ListBlock;

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const SECTION = /^(?:\*\*|__)(.+?)(?:\*\*|__):?\s*$/;
const SECTION_LEAD = /^\*\*(.+?)\*\*(?!\*)(.{1,60})$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s*(```|~~~)/;

/** Без картинок и HTML-тегов: в описаниях это значки и вёрстка GitHub, в приложении они не нужны. */
function clean(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/\s+$/, "");
}

type Entry = { indent: number; ordered: boolean; number: number; text: string };

function buildList(entries: Entry[]): ListBlock {
  const base = entries[0];
  const block: ListBlock = { kind: "list", ordered: base.ordered, start: base.number, items: [] };
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i];
    const nested: Entry[] = [];
    i++;
    while (i < entries.length && entries[i].indent > base.indent + 1) nested.push(entries[i++]);
    block.items.push({ text: entry.text, children: nested.length ? buildList(nested) : null });
  }
  return block;
}

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (FENCE.test(raw)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) code.push(lines[i]);
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    const line = clean(raw);
    if (!line.trim()) {
      flush();
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ kind: "rule" });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }
    const section = SECTION.exec(line.trim());
    if (section && !paragraph.length) {
      blocks.push({ kind: "section", text: section[1] });
      continue;
    }
    // «**Хайдауты** (PoE 1 и PoE 2)» над списком — тоже раздел, хвост приглушён.
    const lead = SECTION_LEAD.exec(line.trim());
    if (lead && !paragraph.length && LIST_ITEM.test(clean(lines.slice(i + 1).find((l) => l.trim()) ?? ""))) {
      blocks.push({ kind: "section", text: lead[1], note: lead[2].trim() });
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const quote: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(clean(lines[i]).replace(/^\s*>\s?/, ""));
      i--;
      blocks.push({ kind: "quote", text: quote.join(" ") });
      continue;
    }
    if (LIST_ITEM.test(line)) {
      flush();
      const entries: Entry[] = [];
      for (; i < lines.length; i++) {
        const next = clean(lines[i]);
        const item = LIST_ITEM.exec(next);
        if (item) {
          const ordered = /\d/.test(item[2]);
          entries.push({ indent: item[1].replace(/\t/g, "    ").length, ordered, number: ordered ? parseInt(item[2], 10) : 1, text: item[3] });
        } else if (next.trim() && /^\s+/.test(next) && entries.length) {
          entries[entries.length - 1].text += " " + next.trim();
        } else break;
      }
      i--;
      if (entries.length) blocks.push(buildList(entries));
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

const INLINE =
  /(\*\*|__)(.+?)\1|~~(.+?)~~|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(?<![\w*])\*(?!\s)([^*]+?)\*(?!\*)|(?<![\w_])_(?!\s)([^_]+?)_(?![\w_])|(https?:\/\/[^\s)<>]+[^\s)<>.,;:!?])/g;

function Inline({ text, onLink }: { text: string; onLink?: (url: string) => void }): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    last = at + m[0].length;
    const k = key++;
    if (m[2] !== undefined) {
      parts.push(
        <strong key={k} className="font-semibold text-text-primary">
          <Inline text={m[2]} onLink={onLink} />
        </strong>,
      );
    } else if (m[3] !== undefined) {
      parts.push(
        <s key={k}>
          <Inline text={m[3]} onLink={onLink} />
        </s>,
      );
    } else if (m[4] !== undefined) {
      parts.push(
        <code key={k} className="rounded-sm bg-bg-hover px-1 font-mono text-label text-text-primary">
          {m[4]}
        </code>,
      );
    } else if (m[5] !== undefined) {
      parts.push(<Link key={k} url={m[6]} onLink={onLink} label={<Inline text={m[5]} onLink={undefined} />} />);
    } else if (m[7] !== undefined || m[8] !== undefined) {
      parts.push(
        <em key={k}>
          <Inline text={m[7] ?? m[8]} onLink={onLink} />
        </em>,
      );
    } else if (m[9] !== undefined) {
      parts.push(<Link key={k} url={m[9]} onLink={onLink} label={m[9]} />);
    }
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function Link({ url, label, onLink }: { url: string; label: ReactNode; onLink?: (url: string) => void }) {
  if (!onLink || !url.startsWith("https://")) return <span className="text-text-primary">{label}</span>;
  return (
    <a
      href={url}
      title={url}
      onClick={(e) => {
        e.preventDefault();
        onLink(url);
      }}
      className="text-text-accent underline-offset-2 hover:underline"
    >
      {label}
    </a>
  );
}

function List({ block, onLink, depth }: { block: ListBlock; onLink?: (url: string) => void; depth: number }) {
  return (
    <ul className={cx("flex flex-col gap-1.5", depth > 0 && "mt-1.5")}>
      {block.items.map((item, i) => (
        <li key={i} className="flex gap-2.5 text-body text-text-primary">
          {block.ordered ? (
            <span className="min-w-4 shrink-0 text-right font-mono text-label leading-5.5 text-text-secondary">{block.start + i}.</span>
          ) : (
            <span aria-hidden className={cx("mt-2 size-1.5 shrink-0 rounded-full", depth === 0 ? "bg-icon-accent" : "border border-icon-default")} />
          )}
          <div className="min-w-0 flex-1">
            <Inline text={item.text} onLink={onLink} />
            {item.children && <List block={item.children} onLink={onLink} depth={depth + 1} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Markdown({ text, onLink, sectionIcon, className }: MarkdownProps) {
  const blocks = parseMarkdown(text);
  return (
    <div className={cx("flex flex-col gap-2.5 break-words", className)}>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case "heading":
            return (
              <p key={i} className={cx("font-semibold text-text-primary", block.level <= 2 ? "text-body-lg" : "text-body", i > 0 && "mt-2")}>
                <Inline text={block.text} onLink={onLink} />
              </p>
            );
          case "section": {
            const Icon = sectionIcon?.(block.text) ?? null;
            return (
              <p key={i} className={cx("flex items-center gap-2 text-body font-semibold text-text-primary", i > 0 && "mt-2")}>
                {Icon ? <Icon aria-hidden className="size-4 shrink-0 text-icon-accent" /> : <span aria-hidden className="h-4 w-1 shrink-0 rounded-full bg-accent-solid" />}
                <Inline text={block.text} onLink={onLink} />
                {block.note && (
                  <span className="font-normal text-text-secondary">
                    <Inline text={block.note} onLink={onLink} />
                  </span>
                )}
              </p>
            );
          }
          case "paragraph":
            return (
              <p key={i} className="text-body text-text-secondary">
                <Inline text={block.text} onLink={onLink} />
              </p>
            );
          case "quote":
            return (
              <blockquote key={i} className="border-l-2 border-border-strong pl-3 text-body text-text-secondary italic">
                <Inline text={block.text} onLink={onLink} />
              </blockquote>
            );
          case "code":
            return (
              <pre key={i} className="overflow-x-auto rounded-md bg-bg-app px-3 py-2 font-mono text-label text-text-primary">
                {block.text}
              </pre>
            );
          case "rule":
            return <hr key={i} className="border-border-subtle" />;
          case "list":
            return (
              <Fragment key={i}>
                <List block={block} onLink={onLink} depth={0} />
              </Fragment>
            );
        }
      })}
    </div>
  );
}
