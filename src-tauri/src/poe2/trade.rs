//! Поиск предмета PoE2 на trade2: спецификация `TradeSearchSpec` (`game: poe2`) по оценённому
//! предмету или по записи справочника и ключу варианта цены. Запрос и ссылку строит общий
//! `trade_query`; моды сопоставляются со статами trade2 из набора PoE2 общим `match_mod` со своим
//! порядком разделов (`rune`, `desecrated`, `skill`).

use item_parser_poe2::{Poe2ModKind, Rarity};
use pob_parser::PobModKind;
use tauri::State;

use super::appraise::Poe2Appraisal;
use super::catalog::{Poe2Catalog, Poe2CatalogItem, Poe2ItemKind};
use super::dataset::Poe2DatasetService;
use crate::dataset::model::ItemRarity;
use crate::game::Game;
use crate::item_mods::ModLabel;
use crate::trade::item_search::{spec_mods, strip_ranges, Line};
use crate::trade::query::{Corrupted, TradeSearchSpec};

/// Порядок разделов статов trade2 по виду мода PoE2: сначала «родной», потом соседние.
fn sections(kind: Poe2ModKind) -> &'static [&'static str] {
    match kind {
        Poe2ModKind::Enchant => &["enchant", "implicit", "explicit"],
        Poe2ModKind::Implicit => &["implicit", "explicit", "enchant"],
        Poe2ModKind::Rune | Poe2ModKind::AddedRune => &["rune", "explicit", "implicit", "enchant"],
        // Покупателю важно значение, а не откуда мод: обычный стат находит и такие же explicit.
        Poe2ModKind::Desecrated => &["explicit", "desecrated"],
        // Расколотый ищется обычным статом, а `fractured.…` — двойником для «Требовать Fractured».
        Poe2ModKind::Fractured => &["explicit", "fractured", "implicit"],
        Poe2ModKind::Crafted => &["crafted", "explicit"],
        Poe2ModKind::Skill => &["skill", "explicit"],
        Poe2ModKind::Explicit => &["explicit", "implicit", "enchant", "desecrated", "crafted", "fractured"],
    }
}

fn pob_kind(kind: Poe2ModKind) -> PobModKind {
    match kind {
        Poe2ModKind::Enchant => PobModKind::Enchant,
        Poe2ModKind::Implicit => PobModKind::Implicit,
        _ => PobModKind::Explicit,
    }
}

/// Спецификация оценённого предмета PoE2; `None` — предмета нет в справочнике. Умолчания как у
/// PoE1: у уникального — имя и база, моды выключены; у волшебного и редкого — найденные моды с
/// MIN = значение − 10 %; осквернение «да» у осквернённого; уровень предмета — не у редких.
pub fn appraisal_spec(catalog: &Poe2Catalog, appraisal: &Poe2Appraisal) -> Option<TradeSearchSpec> {
    let entry = appraisal.catalog_item.as_ref()?;
    let item = &appraisal.item;
    let mut spec = named(catalog, entry);
    if entry.kind == Poe2ItemKind::Gem {
        spec.gem_level = item.gem_level.filter(|l| *l > 1);
        spec.quality = item.quality.filter(|q| *q > 0);
        spec.corrupted = if item.corrupted { Corrupted::Yes } else { Corrupted::No };
        return Some(spec);
    }
    let gear = is_gear(entry.kind);
    let unique = item.rarity == Rarity::Unique;
    spec.rarity = match item.rarity {
        Rarity::Unique if spec.name.is_none() => Some("unique".into()),
        Rarity::Normal if gear => Some("normal".into()),
        Rarity::Magic | Rarity::Rare if gear => Some("nonunique".into()),
        _ => None,
    };
    spec.corrupted = if item.corrupted { Corrupted::Yes } else { Corrupted::Any };
    if gear && !unique {
        spec.category = trade_category(entry).map(str::to_string);
        if item.rarity != Rarity::Rare {
            spec.item_level = item.item_level.filter(|l| *l > 1);
        }
    }
    if entry.kind == Poe2ItemKind::Waystone {
        spec.map_tier = item.waystone_tier;
    }
    if gear || entry.kind == Poe2ItemKind::Waystone {
        spec.identified = Some(!item.unidentified);
    }
    if let Some(Ok(stats)) = &catalog.trade_stats {
        let wanted = matches!(item.rarity, Rarity::Magic | Rarity::Rare);
        let lines: Vec<Line> = item
            .mods
            .iter()
            .flat_map(|m| {
                // Свойства рун и умения цену редкого почти не решают: найдены, но выключены.
                let enabled = wanted && !matches!(m.kind, Poe2ModKind::Rune | Poe2ModKind::AddedRune | Poe2ModKind::Skill);
                let label = m.affix.map(|affix| ModLabel {
                    affix: match affix {
                        item_parser_poe2::Poe2Affix::Prefix => item_parser::Affix::Prefix,
                        item_parser_poe2::Poe2Affix::Suffix => item_parser::Affix::Suffix,
                    },
                    tier: m.tier,
                    exact: m.name.is_some(),
                });
                m.lines.iter().map(move |l| Line {
                    text: strip_ranges(l),
                    kind: pob_kind(m.kind),
                    crafted: m.kind == Poe2ModKind::Crafted,
                    fractured: m.kind == Poe2ModKind::Fractured,
                    enabled,
                    label,
                    sections: Some(sections(m.kind)),
                    poe2_kind: Some(m.kind),
                })
            })
            .collect();
        spec.mods = spec_mods(stats, &lines, item.language, local_slot(entry));
    }
    Some(spec)
}

/// Спецификация записи справочника и варианта цены («Экономика», Watchlist): табличка — своей
/// редкости (`variant=Rare`), остальное — по названию.
pub fn variant_spec(catalog: &Poe2Catalog, entry: &Poe2CatalogItem, variant_key: &str) -> TradeSearchSpec {
    let mut spec = named(catalog, entry);
    if let Some(rarity) = variant_key.strip_prefix("variant=")
        && entry.kind == Poe2ItemKind::Tablet
    {
        spec.rarity = Some(rarity.to_lowercase());
    }
    spec
}

/// Имя и тип на trade2: у уникального — имя и база справочника, у остальных — сама запись.
fn named(catalog: &Poe2Catalog, entry: &Poe2CatalogItem) -> TradeSearchSpec {
    let mut spec = TradeSearchSpec { game: Game::Poe2, ..TradeSearchSpec::empty() };
    if entry.rarity == ItemRarity::Unique {
        spec.name = Some(entry.name.en.clone());
        spec.type_line = entry.base_id.as_deref().and_then(|b| catalog.get(b)).map(|b| b.name.en.clone());
    } else {
        spec.type_line = Some(entry.name.en.clone());
    }
    spec
}

/// С редкостью на trade2: снаряжение, самоцветы, флаконы, обереги, путевые камни, таблички.
fn is_gear(kind: Poe2ItemKind) -> bool {
    matches!(kind, Poe2ItemKind::Equipment | Poe2ItemKind::Jewel | Poe2ItemKind::Flask | Poe2ItemKind::Charm | Poe2ItemKind::Waystone | Poe2ItemKind::Tablet)
}

/// Местные двойники статов (`(Local)`) — у оружия и брони; `match_mod` узнаёт их по слоту.
fn local_slot(entry: &Poe2CatalogItem) -> &'static str {
    match trade_category(entry) {
        Some(c) if c.starts_with("weapon.") || c.starts_with("armour.") => "Weapon",
        _ => "",
    }
}

/// Категория trade2 (`type_filters.category`) по классу базы справочника PoE2.
fn trade_category(entry: &Poe2CatalogItem) -> Option<&'static str> {
    Some(match entry.class_id.as_str() {
        "Bow" => "weapon.bow",
        "Crossbow" => "weapon.crossbow",
        "Claw" => "weapon.claw",
        "Dagger" => "weapon.dagger",
        "One Hand Sword" => "weapon.onesword",
        "One Hand Axe" => "weapon.oneaxe",
        "One Hand Mace" => "weapon.onemace",
        "Spear" => "weapon.spear",
        "Flail" => "weapon.flail",
        "Two Hand Sword" => "weapon.twosword",
        "Two Hand Axe" => "weapon.twoaxe",
        "Two Hand Mace" => "weapon.twomace",
        "Warstaff" => "weapon.warstaff",
        "Talisman" => "weapon.talisman",
        "Wand" => "weapon.wand",
        "Sceptre" => "weapon.sceptre",
        "Staff" => "weapon.staff",
        "FishingRod" => "weapon.rod",
        "Helmet" => "armour.helmet",
        "Body Armour" => "armour.chest",
        "Gloves" => "armour.gloves",
        "Boots" => "armour.boots",
        "Quiver" => "armour.quiver",
        "Shield" => "armour.shield",
        "Focus" => "armour.focus",
        "Buckler" => "armour.buckler",
        "Amulet" => "accessory.amulet",
        "Belt" => "accessory.belt",
        "Ring" => "accessory.ring",
        "Jewel" => "jewel",
        "LifeFlask" => "flask.life",
        "ManaFlask" => "flask.mana",
        "UtilityFlask" => "flask.charm",
        "Map" => "map.waystone",
        "TowerAugmentation" => "map.tablet",
        "Relic" => "sanctum.relic",
        _ => return None,
    })
}

/// Спецификация поиска на trade2 по записи справочника PoE2 и ключу варианта цены.
#[tauri::command]
pub fn poe2_trade_variant_spec(service: State<Poe2DatasetService>, item_id: String, variant_key: String) -> Result<TradeSearchSpec, String> {
    let catalog = service.catalog().ok_or("справочник PoE2 ещё не загружен")?;
    let entry = catalog.get(&item_id).ok_or("предмета нет в справочнике PoE2")?;
    Ok(variant_spec(&catalog, entry, &variant_key))
}
