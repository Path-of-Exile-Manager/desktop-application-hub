//! Справочник PoE2 в памяти: предметы и классы набора `/v1/poe2/bootstrap` с индексами по id,
//! названию и id сайта торговли; фильтры trade2 и моды предметов, если они есть в наборе.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dataset::model::{ItemClass, ItemRarity, ItemSize, LocalizedName, Manifest, ReleaseState, Requirements};
use crate::dataset::{normalize, ItemModsIndex, TradeStatsIndex};

/// Вид предмета PoE2 — свой список (руны и ядра душ, омены, вейстоуны, таблички, чармы…).
/// Незнакомое значение не роняет разбор: становится `Unknown`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum Poe2ItemKind {
    Equipment,
    Flask,
    Charm,
    Jewel,
    Gem,
    UncutGem,
    Currency,
    Omen,
    /// Вставляемое в гнёзда: руны, ядра душ, идолы.
    Augment,
    Fragment,
    Waystone,
    Tablet,
    Relic,
    Other,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2ItemDetails {
    #[serde(default)]
    pub tags: Vec<String>,
    pub requirements: Option<Requirements>,
    pub stack_size: Option<u32>,
    /// Что делает валюта.
    pub description: Option<String>,
}

/// Запись справочника PoE2 (`items.json` набора PoE2).
#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2CatalogItem {
    /// `base:<metadata path>`, `unique:<имя>:<путь базы>`.
    pub id: String,
    pub kind: Poe2ItemKind,
    pub rarity: ItemRarity,
    pub class_id: String,
    pub base_id: Option<String>,
    pub name: LocalizedName,
    pub size: ItemSize,
    pub icon_sha256: Option<String>,
    pub release_state: ReleaseState,
    pub details: Poe2ItemDetails,
    /// Id на trade2 (`exalted`, `divine`…), если есть.
    pub trade_id: Option<String>,
}

// Классы, фильтры trade2 и моды прочитает проверка цен PoE2 (фаза P4); пока они только грузятся.
#[allow(dead_code)]
pub struct Poe2Catalog {
    pub manifest: Manifest,
    pub items: Vec<Poe2CatalogItem>,
    pub classes: Vec<ItemClass>,
    /// Фильтры модов trade2; необязательный файл, как у PoE1.
    pub trade_stats: TradeStatsIndex,
    /// Префиксы и суффиксы предметов; необязательный.
    pub item_mods: ItemModsIndex,
    by_id: HashMap<String, usize>,
    by_trade_id: HashMap<String, usize>,
}

impl Poe2Catalog {
    pub fn new(
        mut manifest: Manifest,
        items: Vec<Poe2CatalogItem>,
        classes: Vec<ItemClass>,
        trade_stats: TradeStatsIndex,
        item_mods: ItemModsIndex,
    ) -> Self {
        if let Some(Ok(index)) = &trade_stats {
            manifest.counts.trade_stats = index.stats.len() as u32;
        }
        if let Some(Ok(index)) = &item_mods {
            manifest.counts.item_mods = index.len() as u32;
        }
        let by_id = items.iter().enumerate().map(|(i, item)| (item.id.clone(), i)).collect();
        let by_trade_id = items.iter().enumerate().filter_map(|(i, item)| item.trade_id.clone().map(|t| (t, i))).collect();
        Self { manifest, items, classes, trade_stats, item_mods, by_id, by_trade_id }
    }

    pub fn get(&self, id: &str) -> Option<&Poe2CatalogItem> {
        self.by_id.get(id).map(|&i| &self.items[i])
    }

    pub fn by_trade_id(&self, trade_id: &str) -> Option<&Poe2CatalogItem> {
        self.by_trade_id.get(trade_id).map(|&i| &self.items[i])
    }

    /// Поиск для интерфейса, как у PoE1: точные совпадения, затем начинающиеся с запроса, затем
    /// содержащие его; русские и английские названия.
    pub fn search(&self, query: &str, limit: usize) -> Vec<&Poe2CatalogItem> {
        let query = normalize(query);
        if query.is_empty() {
            return Vec::new();
        }
        let mut ranked: Vec<(u8, usize)> = Vec::new();
        for (i, item) in self.items.iter().enumerate() {
            let rank = [Some(item.name.en.as_str()), item.name.ru.as_deref()]
                .into_iter()
                .flatten()
                .filter_map(|name| {
                    let name = normalize(name);
                    if name == query {
                        Some(0)
                    } else if name.starts_with(&query) {
                        Some(1)
                    } else if name.contains(&query) {
                        Some(2)
                    } else {
                        None
                    }
                })
                .min();
            if let Some(rank) = rank {
                ranked.push((rank, i));
            }
        }
        ranked.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| self.items[a.1].name.en.len().cmp(&self.items[b.1].name.en.len())));
        ranked.into_iter().take(limit).map(|(_, i)| &self.items[i]).collect()
    }
}
