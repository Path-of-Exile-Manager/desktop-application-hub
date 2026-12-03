//! Разбор текста предмета PoE2: «табличка» (класс, редкость, имя, база) и секции через `--------`.
//! Каркас (секции, разметка, числа) — общий с PoE1 (`item_parser::text`); правила секций —
//! по Exiled Exchange 2 (`renderer/src/parser/Parser.ts`, MIT).

use item_parser::text::{clean_markup, leading_decimal, split_sections};
use item_parser::{Language, ParseError, Rarity};

use crate::item::{
    Poe2Affix, Poe2DamageRange, Poe2DefenceProps, Poe2Mod, Poe2ModKind, Poe2ParsedItem, Poe2WeaponProps, WaystoneProps,
};
use crate::strings::{
    self, Strings, ADDED_RUNE_MARK, CRAFTED_MARK, DASH, DESECRATED_MARK, ENCHANT_MARK, FRACTURED_MARK, IMPLICIT_MARK, RUNE_MARK,
};

/// Разбирает текст предмета PoE2 (Ctrl+Alt+C), английский или русский клиент.
pub fn parse(text: &str) -> Result<Poe2ParsedItem, ParseError> {
    let mut sections = split_sections(text);
    let first = *sections.first().and_then(|s| s.first()).ok_or(ParseError::NotAnItem)?;
    let language = [Language::En, Language::Ru]
        .into_iter()
        .find(|&l| {
            let s = strings::strings(l);
            first.starts_with(s.item_class) || first.starts_with(s.rarity)
        })
        .ok_or(ParseError::NotAnItem)?;
    let s = strings::strings(language);

    let plate = sections.remove(0);
    let mut lines = plate.iter().copied().peekable();
    // У мета-камней игра строку класса не пишет: текст начинается с редкости.
    let item_class = lines.next_if(|l| l.starts_with(s.item_class)).map(|l| l[s.item_class.len()..].trim().to_string());
    let rarity_text = lines.next().and_then(|l| l.strip_prefix(s.rarity)).ok_or(ParseError::MissingRarity)?;
    let rarity = rarity_of(s, rarity_text).ok_or_else(|| ParseError::UnknownRarity(rarity_text.to_string()))?;
    let name = lines.next().map(clean_markup).ok_or(ParseError::NotAnItem)?;
    let base_type = lines.next().map(clean_markup);

    let mut item = Poe2ParsedItem {
        language,
        item_class,
        rarity,
        name,
        base_type,
        item_level: None,
        quality: None,
        gem_level: None,
        stack_size: None,
        rune_sockets: None,
        gem_sockets: None,
        waystone_tier: None,
        uses_remaining: None,
        spirit: None,
        requirements: None,
        corrupted: false,
        twice_corrupted: false,
        sanctified: false,
        fractured: false,
        mirrored: false,
        unmodifiable: false,
        unidentified: false,
        unidentified_tier: None,
        weapon: None,
        defence: None,
        waystone: None,
        mods: Vec::new(),
        note: None,
    };

    for section in &sections {
        parse_section(s, section, &mut item);
    }
    clean_names(s, &mut item);
    Ok(item)
}

fn rarity_of(s: &Strings, text: &str) -> Option<Rarity> {
    let text = text.trim();
    [
        (s.rarity_normal, Rarity::Normal),
        (s.rarity_magic, Rarity::Magic),
        (s.rarity_rare, Rarity::Rare),
        (s.rarity_unique, Rarity::Unique),
        (s.rarity_gem, Rarity::Gem),
        (s.rarity_currency, Rarity::Currency),
        (s.rarity_quest, Rarity::Quest),
    ]
    .into_iter()
    .find_map(|(t, r)| (t == text).then_some(r))
}

fn parse_section(s: &Strings, section: &[&str], item: &mut Poe2ParsedItem) {
    if section.len() == 1 && flag(s, section[0], item) {
        return;
    }
    if let Some(note) = section[0].strip_prefix(s.note) {
        item.note = Some(note.trim().to_string());
        return;
    }
    if section.iter().any(|l| is_header(l)) {
        parse_mods(s, section, item);
        return;
    }
    if section.iter().all(|l| l.starts_with(s.grants_skill)) {
        for line in section {
            item.mods.push(plain_mod(Poe2ModKind::Skill, line.trim().to_string()));
        }
        return;
    }
    if section.iter().any(|l| marked_kind(l).is_some()) {
        // Секция без заголовков: энчанты, руны, собственные свойства простым описанием.
        for line in section {
            let (text, kind) = strip_marks(line);
            item.mods.push(plain_mod(kind.unwrap_or(Poe2ModKind::Implicit), text));
        }
        return;
    }
    for line in section {
        property(s, line, item);
    }
}

/// Однострочные отметки. `true` — строка опознана.
fn flag(s: &Strings, line: &str, item: &mut Poe2ParsedItem) -> bool {
    if line == s.corrupted {
        item.corrupted = true;
    } else if line == s.twice_corrupted {
        item.corrupted = true;
        item.twice_corrupted = true;
    } else if line == s.sanctified {
        item.sanctified = true;
    } else if line == s.fractured_item {
        item.fractured = true;
    } else if line == s.mirrored {
        item.mirrored = true;
    } else if line == s.unmodifiable {
        item.unmodifiable = true;
    } else if let Some(rest) = line.strip_prefix(s.unidentified) {
        let rest = rest.trim();
        if rest.is_empty() {
            item.unidentified = true;
        } else if rest.starts_with(s.unidentified_tier_open) {
            item.unidentified = true;
            item.unidentified_tier = number(rest);
        } else {
            return false;
        }
    } else {
        return false;
    }
    true
}

/// Строка свойства предмета: уровни, урон, защита, требования, свойства путевого камня.
fn property(s: &Strings, line: &str, item: &mut Poe2ParsedItem) {
    let after = |prefix: &str| line.strip_prefix(prefix);
    if let Some(rest) = after(s.requires) {
        requirements(s, rest, item);
    } else if let Some(rest) = after(s.item_level) {
        item.item_level = item.item_level.or(number(rest));
    } else if let Some(rest) = after(s.quality) {
        item.quality = item.quality.or(number(rest));
    } else if let Some(rest) = after(s.stack_size) {
        // «Stack Size: 2,448/40» — разделитель тысяч зависит от языка.
        item.stack_size = item.stack_size.or(number(rest.split('/').next().unwrap_or("")));
    } else if let Some(rest) = after(s.sockets) {
        let tokens: Vec<&str> = rest.split_whitespace().collect();
        let count = |letter: &str| tokens.iter().filter(|t| **t == letter).count() as u32;
        if count("S") > 0 {
            item.rune_sockets = Some(count("S"));
        }
        if count("G") > 0 {
            item.gem_sockets = Some(count("G"));
        }
    } else if item.rarity == Rarity::Gem && item.gem_level.is_none() && line.starts_with(s.gem_level) {
        item.gem_level = number(&line[s.gem_level.len()..]);
    } else if let Some(rest) = after(s.physical_damage) {
        weapon(item).physical = damage(rest).into_iter().next().map(|(r, _)| r);
    } else if let Some(rest) = after(s.elemental_damage) {
        for (range, tag) in damage(rest) {
            set_element(weapon(item), tag.as_deref(), range);
        }
    } else if let Some(rest) = after(s.fire_damage) {
        weapon(item).fire = damage(rest).into_iter().next().map(|(r, _)| r);
    } else if let Some(rest) = after(s.cold_damage) {
        weapon(item).cold = damage(rest).into_iter().next().map(|(r, _)| r);
    } else if let Some(rest) = after(s.lightning_damage) {
        weapon(item).lightning = damage(rest).into_iter().next().map(|(r, _)| r);
    } else if let Some(rest) = after(s.chaos_damage) {
        weapon(item).chaos = damage(rest).into_iter().next().map(|(r, _)| r);
    } else if let Some(rest) = after(s.crit_chance) {
        weapon(item).crit_chance = leading_decimal(rest);
    } else if let Some(rest) = after(s.attacks_per_second) {
        weapon(item).attacks_per_second = leading_decimal(rest);
    } else if let Some(rest) = after(s.reload_time) {
        weapon(item).reload_time = leading_decimal(rest);
    } else if let Some(rest) = after(s.armour) {
        defence(item).armour = number(rest);
    } else if let Some(rest) = after(s.evasion) {
        defence(item).evasion = number(rest);
    } else if let Some(rest) = after(s.energy_shield) {
        defence(item).energy_shield = number(rest);
    } else if let Some(rest) = after(s.block_chance) {
        defence(item).block = number(rest);
    } else if let Some(rest) = after(s.spirit) {
        item.spirit = number(rest);
    } else if let Some(rest) = after(s.waystone_revives) {
        waystone(item).revives = number(rest);
    } else if let Some(rest) = after(s.waystone_pack_size) {
        waystone(item).pack_size = number(rest);
    } else if let Some(rest) = after(s.waystone_magic_monsters) {
        waystone(item).magic_monsters = number(rest);
    } else if let Some(rest) = after(s.waystone_rare_monsters) {
        waystone(item).rare_monsters = number(rest);
    } else if let Some(rest) = after(s.waystone_drop_chance) {
        waystone(item).drop_chance = number(rest);
    } else if let Some(rest) = after(s.waystone_item_rarity) {
        waystone(item).item_rarity = number(rest);
    } else if let Some(rest) = after(s.waystone_monster_rarity) {
        waystone(item).monster_rarity = number(rest);
    } else if let Some(rest) = after(s.waystone_effectiveness) {
        waystone(item).effectiveness = number(rest);
    }
}

fn weapon(item: &mut Poe2ParsedItem) -> &mut Poe2WeaponProps {
    item.weapon.get_or_insert_with(Poe2WeaponProps::default)
}

fn defence(item: &mut Poe2ParsedItem) -> &mut Poe2DefenceProps {
    item.defence.get_or_insert_with(Poe2DefenceProps::default)
}

fn waystone(item: &mut Poe2ParsedItem) -> &mut WaystoneProps {
    item.waystone.get_or_insert_with(WaystoneProps::default)
}

fn set_element(weapon: &mut Poe2WeaponProps, tag: Option<&str>, range: Poe2DamageRange) {
    match tag {
        Some("fire") => weapon.fire = Some(range),
        Some("cold") => weapon.cold = Some(range),
        Some("lightning") => weapon.lightning = Some(range),
        Some("chaos") => weapon.chaos = Some(range),
        _ => {}
    }
}

/// Диапазоны урона: `414-1,043 (augmented)`, у стихий — через `, `: `27-36 (fire), 9-13 (cold)`.
/// Второе — пометка в скобках (`fire`, `augmented`).
fn damage(text: &str) -> Vec<(Poe2DamageRange, Option<String>)> {
    text.split(", ")
        .filter_map(|part| {
            let part = part.trim();
            let token = part.split_whitespace().next()?;
            let (min, max) = token.split_once('-')?;
            let range = Poe2DamageRange { min: min.replace(',', "").parse().ok()?, max: max.replace(',', "").parse().ok()? };
            let tag = part.find('(').and_then(|at| part[at + 1..].split(')').next()).map(str::to_string);
            Some((range, tag))
        })
        .collect()
}

/// Первое целое строки, тысячи через запятую: `+34% (augmented)` → 34, `3,075` → 3075.
fn number(text: &str) -> Option<u32> {
    let start = text.find(|c: char| c.is_ascii_digit())?;
    let digits: String = text[start..].chars().take_while(|c| c.is_ascii_digit() || *c == ',').filter(char::is_ascii_digit).collect();
    digits.parse().ok()
}

/// `Requires: Level 75, 67 (augmented) Str, 67 (unmet) Int`; строка без чисел (`Requires: Bow`) —
/// не требование характеристик. Несколько строк складываются.
fn requirements(s: &Strings, text: &str, item: &mut Poe2ParsedItem) {
    let mut req = item.requirements.unwrap_or_default();
    let mut found = false;
    for part in text.split(',') {
        let mut clean = String::with_capacity(part.len());
        let mut depth = 0;
        for c in part.chars() {
            match c {
                '(' => depth += 1,
                ')' => depth -= 1,
                _ if depth == 0 => clean.push(c),
                _ => {}
            }
        }
        let words: Vec<&str> = clean.split_whitespace().collect();
        match words.as_slice() {
            [word, value, ..] if *word == s.level_word => {
                if let Some(level) = number(value) {
                    req.level = level;
                    found = true;
                }
            }
            [value, attr, ..] => {
                let Some(value) = number(value) else { continue };
                let target = if s.str_words.contains(attr) {
                    &mut req.str
                } else if s.dex_words.contains(attr) {
                    &mut req.dex
                } else if s.int_words.contains(attr) {
                    &mut req.int
                } else {
                    continue;
                };
                *target = value;
                found = true;
            }
            _ => {}
        }
    }
    if found {
        item.requirements = Some(req);
    }
}

/// Заряды таблички по шаблону с `#`: `17 uses remaining`, `Осталось зарядов - 17`.
fn uses_remaining(s: &Strings, line: &str) -> Option<u32> {
    s.uses_remaining.iter().find_map(|pattern| {
        let (before, after) = pattern.split_once('#')?;
        let value = line.strip_prefix(before)?.strip_suffix(after)?;
        value.trim().parse().ok()
    })
}

fn is_header(line: &str) -> bool {
    line.starts_with('{') && line.ends_with('}')
}

fn plain_mod(kind: Poe2ModKind, line: String) -> Poe2Mod {
    Poe2Mod { kind, affix: None, name: None, tier: None, unique: false, lines: vec![line] }
}

fn parse_mods(s: &Strings, section: &[&str], item: &mut Poe2ParsedItem) {
    let mut current: Option<Poe2Mod> = None;
    for line in section {
        if is_header(line) {
            item.mods.extend(current.take());
            current = Some(parse_header(s, line));
            continue;
        }
        // Строка-подсказка вроде «(Тег — описание)» к свойству не относится.
        if line.starts_with('(') && line.ends_with(')') {
            continue;
        }
        if let Some(uses) = uses_remaining(s, line) {
            item.uses_remaining = Some(uses);
            continue;
        }
        let (text, mark) = strip_marks(line);
        match current.as_mut() {
            Some(m) => {
                // Пометка строки уточняет вид мода с обычным заголовком: «Prefix Modifier» + «(desecrated)».
                if let Some(mark @ (Poe2ModKind::Desecrated | Poe2ModKind::Fractured | Poe2ModKind::Crafted)) = mark
                    && m.kind == Poe2ModKind::Explicit
                {
                    m.kind = mark;
                }
                m.lines.push(text);
            }
            None => item.mods.push(plain_mod(mark.unwrap_or(Poe2ModKind::Implicit), text)),
        }
    }
    item.mods.extend(current);
}

/// Заголовок свойства: `{ Fractured Prefix Modifier "Electrocuting" (Tier: 2) — Damage, Lightning }`,
/// `{ Префикс "Сидеритовые"  (Уровень: 1) — Мана }`, `{ Unique Modifier — Defences }`.
fn parse_header(s: &Strings, line: &str) -> Poe2Mod {
    let inner = line.trim_start_matches('{').trim_end_matches('}').trim();
    let head = inner.split(DASH).next().unwrap_or("").trim();
    let (kind_text, rest) = match head.find(['"', '(']) {
        Some(at) => (head[..at].trim(), &head[at..]),
        None => (head, ""),
    };
    let name = rest.strip_prefix('"').and_then(|r| r.split('"').next()).map(str::to_string).filter(|n| !n.is_empty());
    let tier = rest.rfind('(').and_then(|at| number(&rest[at..]));
    let lower = kind_text.to_lowercase();
    let has = |word: &str| lower.contains(word);

    let mut m = Poe2Mod { kind: Poe2ModKind::Explicit, affix: None, name, tier, unique: false, lines: Vec::new() };
    if kind_text == s.corruption_enhancement || kind_text == s.enchant_modifier {
        m.kind = Poe2ModKind::Enchant;
        return m;
    }
    if has(&s.implicit_modifier.to_lowercase()) {
        m.kind = Poe2ModKind::Implicit;
        return m;
    }
    m.affix = if has(s.word_prefix) {
        Some(Poe2Affix::Prefix)
    } else if has(s.word_suffix) {
        Some(Poe2Affix::Suffix)
    } else {
        None
    };
    m.kind = if has(s.word_fractured) {
        Poe2ModKind::Fractured
    } else if has(s.word_desecrated) {
        Poe2ModKind::Desecrated
    } else if has(s.word_crafted) {
        Poe2ModKind::Crafted
    } else {
        Poe2ModKind::Explicit
    };
    m.unique = has(s.word_unique);
    m
}

/// Вид по пометке в конце строки.
fn marked_kind(line: &str) -> Option<Poe2ModKind> {
    let line = line.trim_end();
    [
        (ENCHANT_MARK, Poe2ModKind::Enchant),
        (IMPLICIT_MARK, Poe2ModKind::Implicit),
        (ADDED_RUNE_MARK, Poe2ModKind::AddedRune),
        (RUNE_MARK, Poe2ModKind::Rune),
        (DESECRATED_MARK, Poe2ModKind::Desecrated),
        (FRACTURED_MARK, Poe2ModKind::Fractured),
        (CRAFTED_MARK, Poe2ModKind::Crafted),
    ]
    .into_iter()
    .find_map(|(mark, kind)| line.ends_with(mark).then_some(kind))
}

/// Строка мода без пометки и ` — Unscalable Value`; вид — по пометке.
fn strip_marks(line: &str) -> (String, Option<Poe2ModKind>) {
    let mut text = line.trim();
    let kind = marked_kind(text);
    for mark in [ENCHANT_MARK, IMPLICIT_MARK, ADDED_RUNE_MARK, RUNE_MARK, DESECRATED_MARK, FRACTURED_MARK, CRAFTED_MARK] {
        if let Some(stripped) = text.strip_suffix(mark) {
            text = stripped;
        }
    }
    let text = text.split(&format!(" {DASH} ")).next().unwrap_or(text);
    (text.trim().to_string(), kind)
}

/// `Superior` / `Exceptional` у обычных и неопознанных; тир путевого камня и уровень неогранённого
/// камня — из названия (названия в справочнике PoE2 их сохраняют).
fn clean_names(s: &Strings, item: &mut Poe2ParsedItem) {
    if item.rarity == Rarity::Normal || item.unidentified {
        for p in s.superior_prefixes {
            if let Some(rest) = item.name.strip_prefix(p) {
                item.name = rest.to_string();
                break;
            }
        }
        if let Some(suffix) = s.superior_suffix
            && let Some(rest) = item.name.strip_suffix(suffix)
        {
            item.name = rest.to_string();
        }
    }
    for target in [Some(&item.name), item.base_type.as_ref()].into_iter().flatten() {
        if let Some(at) = target.rfind(s.waystone_tier_open)
            && target.ends_with(')')
        {
            item.waystone_tier = item.waystone_tier.or(number(&target[at..]));
        }
    }
    let lower = item.name.to_lowercase();
    if item.gem_level.is_none()
        && let Some(at) = lower.rfind(&s.uncut_level_open.to_lowercase())
        && lower.ends_with(')')
    {
        item.gem_level = number(&lower[at..]);
    }
}
