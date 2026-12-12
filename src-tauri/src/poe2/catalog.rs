//! Справочник PoE2 в памяти: предметы и классы набора `/v1/poe2/bootstrap` с индексами по id,
//! названию и id сайта торговли; фильтры trade2 и моды предметов, если они есть в наборе.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dataset::model::{Ascendancy, ItemClass, ItemRarity, ItemSize, LocalizedName, Manifest, ReleaseState, Requirements};
use super::map_search::Poe2MapSearch;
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
    /// Только у камней; в наборах до данных камней поля нет.
    #[serde(default)]
    pub gem: Option<Poe2GemDetails>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum Poe2GemType {
    Active,
    /// Постоянные умения с резервом духа, в том числе мета-камни.
    Spirit,
    Support,
    #[serde(other)]
    Unknown,
}

/// Камень по RePoE `skill_gems` и `skills`; тексты английские.
#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2GemDetails {
    #[serde(rename = "type")]
    pub gem_type: Poe2GemType,
    /// `R`, `G`, `B`, `W`.
    pub color: String,
    #[serde(default)]
    pub tags: Vec<String>,
    /// Поддержка родословной: уникальная, со своей ценой.
    #[serde(default)]
    pub lineage: bool,
    /// Уровень неогранённого камня, из которого он вырезается; 0 — нет.
    #[serde(default)]
    pub tier: u32,
    /// Что делает умение или что поддерживает поддержка.
    pub description: Option<String>,
    /// Строки, не зависящие от уровня: эффект поддержки, постоянные статы умения.
    #[serde(default)]
    pub stats: Vec<String>,
    /// Сколько духа резервирует постоянное умение.
    pub spirit: Option<u32>,
    /// Множитель стоимости у поддержки, % (100 — без изменения).
    pub cost_multiplier: Option<u32>,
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

pub struct Poe2Catalog {
    pub manifest: Manifest,
    pub items: Vec<Poe2CatalogItem>,
    pub classes: Vec<ItemClass>,
    /// Фильтры модов trade2; необязательный файл, как у PoE1.
    pub trade_stats: TradeStatsIndex,
    /// Префиксы и суффиксы предметов; необязательный. Подписи модов PoE2 — позже.
    #[allow(dead_code)]
    pub item_mods: ItemModsIndex,
    /// Путевые камни и таблички для вкладки «RegEx карт»; необязательный.
    pub map_search: Option<Result<Poe2MapSearch, String>>,
    /// Портреты классов и восхождений PoE2 (вкладка «Билды»); необязательный.
    pub ascendancies: Option<Result<Vec<Ascendancy>, String>>,
    by_id: HashMap<String, usize>,
    by_trade_id: HashMap<String, usize>,
    /// Нормализованное английское и русское название → записи.
    by_name: HashMap<String, Vec<usize>>,
}

impl Poe2Catalog {
    pub fn new(
        mut manifest: Manifest,
        items: Vec<Poe2CatalogItem>,
        classes: Vec<ItemClass>,
        trade_stats: TradeStatsIndex,
        item_mods: ItemModsIndex,
        map_search: Option<Result<Poe2MapSearch, String>>,
        ascendancies: Option<Result<Vec<Ascendancy>, String>>,
    ) -> Self {
        if let Some(Ok(index)) = &trade_stats {
            manifest.counts.trade_stats = index.stats.len() as u32;
        }
        if let Some(Ok(index)) = &item_mods {
            manifest.counts.item_mods = index.len() as u32;
        }
        let by_id = items.iter().enumerate().map(|(i, item)| (item.id.clone(), i)).collect();
        let by_trade_id = items.iter().enumerate().filter_map(|(i, item)| item.trade_id.clone().map(|t| (t, i))).collect();
        let mut by_name: HashMap<String, Vec<usize>> = HashMap::new();
        for (i, item) in items.iter().enumerate() {
            for name in [Some(item.name.en.as_str()), item.name.ru.as_deref()].into_iter().flatten() {
                let list = by_name.entry(normalize(name)).or_default();
                if !list.contains(&i) {
                    list.push(i);
                }
            }
        }
        Self { manifest, items, classes, trade_stats, item_mods, map_search, ascendancies, by_id, by_trade_id, by_name }
    }

    /// Записи с таким английским или русским названием.
    pub fn find_by_name(&self, name: &str) -> Vec<&Poe2CatalogItem> {
        self.by_name.get(&normalize(name)).map(|list| list.iter().map(|&i| &self.items[i]).collect()).unwrap_or_default()
    }

    /// База, название которой содержится в имени волшебного предмета: самое длинное совпадение
    /// среди обычных записей, целыми словами.
    pub fn find_base_in(&self, name: &str) -> Vec<&Poe2CatalogItem> {
        let haystack = format!(" {} ", normalize(name));
        let mut best: Vec<&Poe2CatalogItem> = Vec::new();
        let mut best_len = 0;
        for item in self.items.iter().filter(|i| i.rarity == ItemRarity::Normal) {
            for candidate in [Some(item.name.en.as_str()), item.name.ru.as_deref()].into_iter().flatten() {
                let needle = normalize(candidate);
                if needle.len() >= best_len && haystack.contains(&format!(" {needle} ")) {
                    if needle.len() > best_len {
                        best.clear();
                        best_len = needle.len();
                    }
                    if !best.iter().any(|b| b.id == item.id) {
                        best.push(item);
                    }
                }
            }
        }
        best
    }

    /// Id класса по названию из игры (`Crossbows`, `Нательные доспехи`).
    pub fn class_id_by_name(&self, name: &str) -> Option<&str> {
        let name = normalize(name);
        self.classes
            .iter()
            .find(|c| normalize(&c.name.en) == name || c.name.ru.as_deref().map(normalize).as_deref() == Some(name.as_str()))
            .map(|c| c.id.as_str())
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
