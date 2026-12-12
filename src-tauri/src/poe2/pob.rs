//! Этап сборки Path of Building 2 с ценами PoE2 (вкладка «Билды» в режиме PoE 2;
//! shared/docs/poe2-research.md, P7). Как `pob_stage.rs`, но по справочнику и ценам PoE2 (exalted):
//! предмет PoB2 переписывается текстом игры с пометками расширенного описания (` (rune)`,
//! ` (implicit)`…) и оценивается тем же `appraise_item`, что и захваченный предмет; поиск — trade2.

use std::collections::HashMap;

use pob_parser::{PobBuild, PobGame, PobGem, PobItem, PobModKind, PobRarity};
use tauri::{AppHandle, Manager};

use super::appraise::appraise_item;
use super::catalog::{Poe2Catalog, Poe2CatalogItem, Poe2GemType, Poe2ItemKind};
use super::dataset::Poe2DatasetService;
use super::trade::{appraisal_spec, variant_spec};
use crate::appraise::PriceMatch;
use crate::dataset::model::{CatalogItem, GemColor, ItemDetails, ItemKind};
use crate::pob_stage::{section_of, PobGemRow, PobSection, PobStage, PobStageRow};
use crate::prices::{Poe2PricesService, Price};
use crate::trade::query::{build_query, Corrupted};

pub fn stage(app: &AppHandle, code: &str, item_set: usize, skill_set: usize, tree_spec: usize) -> Result<PobStage, String> {
    let build = pob_parser::parse_code_for(code, PobGame::Poe2).map_err(|e| e.to_string())?;
    let catalog = app.state::<Poe2DatasetService>().catalog().ok_or("справочник PoE2 ещё не загружен")?;
    let prices = app.state::<Poe2PricesService>();
    let variants = |id: &str| prices.variants(id);
    Ok(build_stage(&build, &catalog, &variants, prices.league(), item_set, skill_set, tree_spec))
}

pub(crate) fn build_stage(
    build: &PobBuild,
    catalog: &Poe2Catalog,
    prices: &dyn Fn(&str) -> Vec<Price>,
    league: Option<String>,
    item_set: usize,
    skill_set: usize,
    tree_spec: usize,
) -> PobStage {
    let mut rows = Vec::new();
    if let Some(set) = build.item_sets.get(item_set) {
        for slot in &set.slots {
            let Some(item) = build.item(slot.item_id) else { continue };
            rows.push(item_row(catalog, prices, item, section_of(&slot.name, item), &slot.name, format!("item|{}|{}", slot.name, item.name)));
        }
    }
    if let Some(tree) = build.tree_specs.get(tree_spec) {
        for socket in &tree.sockets {
            let Some(item) = build.item(socket.item_id) else { continue };
            rows.push(item_row(catalog, prices, item, PobSection::Jewels, "Tree", format!("jewel|{}|{}", socket.node_id, item.name)));
        }
    }
    if let Some(set) = build.skill_sets.get(skill_set) {
        let mut seen: HashMap<String, u32> = HashMap::new();
        for (index, group) in set.groups.iter().enumerate() {
            // Умение даёт предмет — покупать нечего.
            if group.source.is_some() {
                continue;
            }
            let label = group.slot.clone().or_else(|| group.label.clone().filter(|l| !l.trim().is_empty()));
            let place = label.clone().unwrap_or_else(|| format!("#{}", index + 1));
            for gem in &group.gems {
                let mut key = format!("gem|{place}|{}", gem.name);
                let n = seen.entry(key.clone()).or_default();
                *n += 1;
                if *n > 1 {
                    key = format!("{key}|{n}");
                }
                let enabled = group.enabled && gem.enabled;
                rows.push(gem_row(catalog, prices, gem, PobGemRow { gem: gem.clone(), group: index, group_label: label.clone(), enabled }, place.clone(), key));
            }
        }
    }
    let counted = rows.iter().filter(|r| r.counted);
    let total_chaos = counted.clone().filter_map(|r| r.price.as_ref()).map(|p| p.chaos_value).sum();
    let unpriced = counted.filter(|r| r.price.is_none()).count() as u32;
    PobStage { rows, league, total_chaos, unpriced }
}

fn item_row(catalog: &Poe2Catalog, prices: &dyn Fn(&str) -> Vec<Price>, item: &PobItem, section: PobSection, slot: &str, key: String) -> PobStageRow {
    let parsed = match item_parser_poe2::parse(&game_text(item)) {
        Ok(parsed) => parsed,
        Err(e) => return empty_row(item, section, slot, key, format!("предмет не разобран: {e}")),
    };
    let mut appraisal = appraise_item(catalog, prices, parsed);
    appraisal.trade_spec = appraisal_spec(catalog, &appraisal);
    let mut notes = appraisal.notes;
    let (mut price, mut price_match) = (appraisal.price, appraisal.price_match);
    // Цена базы редкого предмета ничего не говорит о цене самого предмета.
    if matches!(item.rarity, PobRarity::Rare) {
        notes.retain(|n| !n.starts_with("редкий") && !n.starts_with("в текущей лиге"));
        notes.push("редкий — цену укажите вручную после поиска на trade2".into());
        price = None;
        price_match = None;
    }
    let spec = appraisal.trade_spec;
    let (mods_searched, mods_unavailable) = spec.as_ref().map_or((0, 0), |s| s.counts());
    let trade = spec.as_ref().and_then(|s| build_query(s).ok());
    PobStageRow {
        key,
        section,
        slot: slot.to_string(),
        item: Some(item.clone()),
        gem: None,
        spec,
        mods_searched,
        mods_unavailable,
        counted: true,
        catalog_item: appraisal.catalog_item.as_ref().map(as_catalog_item),
        poe2_gem: None,
        variant_key: appraisal.variant_key,
        price,
        price_match,
        trade,
        notes,
    }
}

fn empty_row(item: &PobItem, section: PobSection, slot: &str, key: String, note: String) -> PobStageRow {
    PobStageRow {
        key,
        section,
        slot: slot.to_string(),
        item: Some(item.clone()),
        gem: None,
        spec: None,
        mods_searched: 0,
        mods_unavailable: 0,
        counted: true,
        catalog_item: None,
        poe2_gem: None,
        variant_key: None,
        price: None,
        price_match: None,
        trade: None,
        notes: vec![note],
    }
}

fn gem_row(catalog: &Poe2Catalog, prices: &dyn Fn(&str) -> Vec<Price>, gem: &PobGem, row: PobGemRow, slot: String, key: String) -> PobStageRow {
    let entry = gem_entry(catalog, gem);
    let mut notes = Vec::new();
    let (price, price_match) = match entry {
        Some(entry) => {
            let variants = prices(&entry.id);
            match variants.iter().find(|p| p.variant_key.is_empty()).or(variants.first()) {
                Some(p) => (Some(p.clone()), Some(PriceMatch::Exact)),
                None => {
                    notes.push("в текущей лиге цены на камень нет".into());
                    (None, None)
                }
            }
        }
        None => {
            notes.push(format!("в справочнике PoE2 нет камня «{}»", gem.name));
            (None, None)
        }
    };
    let spec = entry.map(|entry| {
        let mut spec = variant_spec(catalog, entry, "");
        spec.gem_level = Some(gem.level).filter(|l| *l > 1);
        spec.quality = Some(gem.quality).filter(|q| *q > 0);
        spec.corrupted = if gem.corrupted { Corrupted::Yes } else { Corrupted::No };
        spec
    });
    let trade = spec.as_ref().and_then(|s| build_query(s).ok());
    PobStageRow {
        key,
        section: PobSection::Gems,
        slot,
        item: None,
        spec,
        mods_searched: 0,
        mods_unavailable: 0,
        counted: row.enabled,
        gem: Some(row),
        catalog_item: entry.map(as_catalog_item),
        poe2_gem: entry.and_then(|e| e.details.gem.clone()),
        variant_key: entry.map(|_| String::new()),
        price,
        price_match,
        trade,
        notes,
    }
}

/// Камень справочника PoE2: по названию, затем по пути в данных игры (PoB2 пишет и
/// `Metadata/Items/Gem/…`, и `Metadata/Items/Gems/…`).
fn gem_entry<'a>(catalog: &'a Poe2Catalog, gem: &PobGem) -> Option<&'a Poe2CatalogItem> {
    let is_gem = |c: &&Poe2CatalogItem| c.kind == Poe2ItemKind::Gem;
    catalog.find_by_name(&gem.name).into_iter().find(is_gem).or_else(|| {
        let id = gem.gem_id.as_deref()?;
        [id.to_string(), id.replacen("Metadata/Items/Gem/", "Metadata/Items/Gems/", 1)]
            .iter()
            .find_map(|path| catalog.get(&format!("base:{path}")))
            .filter(is_gem)
    })
}

/// Предмет PoB2 → текст из игры (английский, с пометками расширенного описания): так его
/// разбирает `item_parser_poe2` и находит в справочнике `appraise_item`.
pub fn game_text(item: &PobItem) -> String {
    let rarity = match item.rarity {
        PobRarity::Normal => "Normal",
        PobRarity::Magic => "Magic",
        PobRarity::Rare => "Rare",
        PobRarity::Unique | PobRarity::Relic => "Unique",
    };
    let named = matches!(item.rarity, PobRarity::Rare | PobRarity::Unique | PobRarity::Relic);
    let mut sections: Vec<Vec<String>> = Vec::new();
    let mut header = vec![format!("Rarity: {rarity}")];
    if named {
        // Редкий из крафтера PoB зовётся `New Item`: имя не важно, важна база.
        header.push(item.name.clone());
        header.push(base_name(&item.base).to_string());
    } else {
        header.push(item.base.clone());
    }
    sections.push(header);
    let mut properties = Vec::new();
    if let Some(quality) = item.quality.filter(|q| *q > 0) {
        properties.push(format!("Quality: +{quality}%"));
    }
    if !properties.is_empty() {
        sections.push(properties);
    }
    if let Some(sockets) = &item.sockets
        && !sockets.text.trim().is_empty()
    {
        sections.push(vec![format!("Sockets: {}", sockets.text.trim())]);
    }
    if let Some(level) = item.item_level {
        sections.push(vec![format!("Item Level: {level}")]);
    }
    let marked = |kinds: &[PobModKind]| -> Vec<String> {
        item.mods
            .iter()
            .filter(|m| kinds.contains(&m.kind))
            .map(|m| {
                let mark = if m.rune {
                    " (rune)"
                } else if m.kind == PobModKind::Enchant {
                    " (enchant)"
                } else if m.kind == PobModKind::Implicit {
                    " (implicit)"
                } else if m.desecrated {
                    " (desecrated)"
                } else if m.fractured {
                    " (fractured)"
                } else if m.crafted {
                    " (crafted)"
                } else {
                    ""
                };
                format!("{}{mark}", m.line)
            })
            .collect()
    };
    for kinds in [&[PobModKind::Enchant][..], &[PobModKind::Implicit]] {
        let lines = marked(kinds);
        if !lines.is_empty() {
            sections.push(lines);
        }
    }
    // Простой текст игры не отличает свойства предмета от модов: моды — с заголовками
    // расширенного описания, как после Ctrl+Alt+C (у руны — пометка без заголовка).
    let header = if named && !matches!(item.rarity, PobRarity::Rare) { "{ Unique Modifier }" } else { "{ Modifier }" };
    let explicit: Vec<String> = marked(&[PobModKind::Explicit, PobModKind::Crucible, PobModKind::Scourge])
        .into_iter()
        .flat_map(|line| if line.ends_with(" (rune)") { vec![line] } else { vec![header.to_string(), line] })
        .collect();
    if !explicit.is_empty() {
        sections.push(explicit);
    }
    if item.corrupted {
        sections.push(vec!["Corrupted".into()]);
    }
    sections.into_iter().map(|s| s.join("\n")).collect::<Vec<_>>().join("\n--------\n")
}

/// База без уточнения PoB в скобках: `Two-Toned Boots (Armour/Energy Shield)` → `Two-Toned Boots`.
fn base_name(base: &str) -> &str {
    base.split_once(" (").map_or(base, |(name, _)| name)
}

/// Запись справочника PoE2 в форме PoE1 для строк этапа: интерфейс берёт у неё имя, иконку,
/// размер и признак поддержки камня.
fn as_catalog_item(entry: &Poe2CatalogItem) -> CatalogItem {
    let tags = entry.details.tags.clone();
    let (kind, details) = match entry.kind {
        Poe2ItemKind::Equipment => (ItemKind::Equipment, ItemDetails::Equipment { tags, requirements: entry.details.requirements.clone() }),
        Poe2ItemKind::Flask | Poe2ItemKind::Charm => (ItemKind::Flask, ItemDetails::Flask { tags }),
        Poe2ItemKind::Jewel => (ItemKind::Jewel, ItemDetails::Jewel { tags }),
        Poe2ItemKind::Gem | Poe2ItemKind::UncutGem => {
            // Тег поддержки в PoE2 — `support_gem`; надёжнее класс или данные камня.
            let is_support = entry.details.gem.as_ref().map_or_else(
                || entry.class_id == "Support Skill Gem" || tags.iter().any(|t| t.eq_ignore_ascii_case("support_gem")),
                |g| g.gem_type == Poe2GemType::Support,
            );
            let color = match entry.details.gem.as_ref().map(|g| g.color.as_str()) {
                Some("R") => GemColor::Red,
                Some("G") => GemColor::Green,
                Some("B") => GemColor::Blue,
                _ => GemColor::White,
            };
            (ItemKind::Gem, ItemDetails::Gem { is_support, color, max_level: 20, tags })
        }
        Poe2ItemKind::Waystone => (ItemKind::Map, ItemDetails::Map { tier: None }),
        _ => (ItemKind::Other, ItemDetails::Other),
    };
    CatalogItem {
        id: entry.id.clone(),
        kind,
        rarity: entry.rarity,
        class_id: entry.class_id.clone(),
        base_id: entry.base_id.clone(),
        name: entry.name.clone(),
        size: entry.size,
        icon_sha256: entry.icon_sha256.clone(),
        release_state: entry.release_state,
        details,
        unique: None,
        trade_id: entry.trade_id.clone(),
    }
}
