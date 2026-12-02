//! «Экономика» Path of Exile 2: цены текущей лиги PoE2 по разделам. Раздел — по справочнику PoE2
//! (вид, редкость, класс, название). Строки — те же `EconomyRow`, цена в exalted.

use tauri::State;

use super::catalog::{Poe2CatalogItem, Poe2ItemKind};
use super::dataset::Poe2DatasetService;
use crate::dataset::model::ItemRarity;
use crate::economy::{ALL, EconomyCategory, EconomyOverview, EconomyRow};
use crate::prices::{Poe2PricesService, Price};

const WEAPON_CLASSES: [&str; 18] = [
    "One Hand Sword",
    "Two Hand Sword",
    "One Hand Axe",
    "Two Hand Axe",
    "One Hand Mace",
    "Two Hand Mace",
    "Dagger",
    "Claw",
    "Spear",
    "Flail",
    "Wand",
    "Staff",
    "Warstaff",
    "Sceptre",
    "Bow",
    "Crossbow",
    "Talisman",
    "TrapTool",
];
const ARMOUR_CLASSES: [&str; 8] = [
    "Body Armour",
    "Boots",
    "Gloves",
    "Helmet",
    "Shield",
    "Buckler",
    "Focus",
    "Quiver",
];

/// Раздел предмета PoE2: id как в интерфейсе (`currency`, `runes`, `unique-armours`…).
pub fn category_of(item: &Poe2CatalogItem) -> &'static str {
    let name = item.name.en.as_str();
    let class = item.class_id.as_str();
    let unique = item.rarity == ItemRarity::Unique;
    match item.kind {
        Poe2ItemKind::Currency if name.contains("Essence") => "essences",
        Poe2ItemKind::Currency if name.contains("Catalyst") => "catalysts",
        Poe2ItemKind::Currency if name.starts_with("Distilled ") || name.contains("Liquid ") => {
            "emotions"
        }
        Poe2ItemKind::Currency if name.contains("Alloy") || name.contains("Verisium") => "verisium",
        Poe2ItemKind::Currency => "currency",
        Poe2ItemKind::Omen => "omens",
        Poe2ItemKind::Augment if name.contains("Idol") => "idols",
        Poe2ItemKind::Augment if name.contains("Rune") => "runes",
        Poe2ItemKind::Augment => "soul-cores",
        Poe2ItemKind::UncutGem => "uncut-gems",
        Poe2ItemKind::Gem => "gems",
        Poe2ItemKind::Fragment => "fragments",
        Poe2ItemKind::Waystone => "waystones",
        Poe2ItemKind::Tablet if unique => "unique-tablets",
        Poe2ItemKind::Tablet => "tablets",
        Poe2ItemKind::Relic => "unique-relics",
        Poe2ItemKind::Jewel if unique => "unique-jewels",
        Poe2ItemKind::Flask if unique => "unique-flasks",
        Poe2ItemKind::Charm if unique => "unique-charms",
        Poe2ItemKind::Equipment if unique && WEAPON_CLASSES.contains(&class) => "unique-weapons",
        Poe2ItemKind::Equipment if unique && ARMOUR_CLASSES.contains(&class) => "unique-armours",
        Poe2ItemKind::Equipment if unique => "unique-accessories",
        Poe2ItemKind::Equipment
        | Poe2ItemKind::Jewel
        | Poe2ItemKind::Flask
        | Poe2ItemKind::Charm => "base-types",
        _ => "other",
    }
}

fn row(item: &Poe2CatalogItem, price: &Price) -> EconomyRow {
    EconomyRow {
        item_id: item.id.clone(),
        variant_key: price.variant_key.clone(),
        name_en: item.name.en.clone(),
        name_ru: item.name.ru.clone(),
        icon_sha256: item.icon_sha256.clone(),
        chaos_value: price.chaos_value,
        reliable: price.reliable,
        listings: price.sources.iter().filter_map(|s| s.listing_count).max(),
        updated_at: price.updated_at.clone(),
        category: category_of(item).to_string(),
    }
}

/// Разделы с числом строк и иконкой — как `economy_overview` PoE1.
pub fn overview(
    dataset: &State<Poe2DatasetService>,
    prices: &State<Poe2PricesService>,
) -> EconomyOverview {
    let Some(catalog) = dataset.catalog() else {
        return EconomyOverview {
            league: prices.league(),
            categories: Vec::new(),
        };
    };
    let mut categories: Vec<(EconomyCategory, f64)> = Vec::new();
    for price in prices.all() {
        let Some(item) = catalog.get(&price.item_id) else {
            continue;
        };
        let id = category_of(item);
        // У биржи нет лотов: иконка раздела — самый дорогой предмет.
        let weight = price
            .sources
            .iter()
            .filter_map(|s| s.listing_count)
            .max()
            .map(f64::from)
            .unwrap_or(price.chaos_value);
        match categories.iter_mut().find(|(c, _)| c.id == id) {
            Some((c, best)) => {
                c.count += 1;
                if weight > *best && item.icon_sha256.is_some() {
                    *best = weight;
                    c.icon_sha256 = item.icon_sha256.clone();
                }
            }
            None => categories.push((
                EconomyCategory {
                    id: id.to_string(),
                    count: 1,
                    icon_sha256: item.icon_sha256.clone(),
                },
                weight,
            )),
        }
    }
    EconomyOverview {
        league: prices.league(),
        categories: categories.into_iter().map(|(c, _)| c).collect(),
    }
}

/// Строки раздела (`all` — всех), дорогие сверху.
pub fn rows(
    dataset: &State<Poe2DatasetService>,
    prices: &State<Poe2PricesService>,
    category: &str,
) -> Vec<EconomyRow> {
    let Some(catalog) = dataset.catalog() else {
        return Vec::new();
    };
    let mut rows: Vec<EconomyRow> = prices
        .all()
        .iter()
        .filter_map(|price| {
            catalog
                .get(&price.item_id)
                .filter(|item| category == ALL || category_of(item) == category)
                .map(|item| row(item, price))
        })
        .collect();
    rows.sort_by(|a, b| b.chaos_value.total_cmp(&a.chaos_value));
    rows
}
