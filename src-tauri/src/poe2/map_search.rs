//! `map-search.json` набора PoE2: моды путевых камней и табличек семействами, их свойства и
//! строки поиска сундука (бэкенд, `poe2-map-search-sync`; shared/docs/poe2-research.md, P6).
//! Вкладка «RegEx карт» в режиме PoE 2 собирает из них выражение.

use serde::{Deserialize, Serialize};
use tauri::State;
use ts_rs::TS;

use super::dataset::Poe2DatasetService;

pub const FILE: &str = "map-search.json";

/// Путевые камни или таблички.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum Poe2MapScope {
    Waystone,
    Tablet,
}

#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2SearchToken {
    /// Фрагмент регулярки для поиска сундука; `null` — короткого не нашлось.
    pub token: Option<String>,
    /// Другие записи, которые токен тоже находит.
    pub overlaps: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2LocalizedSearch {
    pub en: Poe2SearchToken,
    pub ru: Option<Poe2SearchToken>,
}

#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2ModLines {
    pub en: Vec<String>,
    pub ru: Option<Vec<String>>,
}

/// Семейство мода: тиры одного `type` RePoE, диапазоны сведены.
#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2MapMod {
    /// `waystone:<slug>`, `tablet:<slug>`.
    pub id: String,
    pub scope: Poe2MapScope,
    /// `PREFIX` / `SUFFIX`.
    pub affix: String,
    /// Виды табличек, на которых мод выпадает (`ritual`…).
    #[serde(default)]
    pub tablets: Vec<String>,
    pub lines: Poe2ModLines,
    pub search: Poe2LocalizedSearch,
}

#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2PropertyText {
    pub en: String,
    pub ru: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2PropertyLines {
    pub en: Vec<String>,
    pub ru: Vec<String>,
}

/// Свойство: число камня (`NUMBER`), признак (`FLAG`), тир в названии базы (`RANGE`).
#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2MapProperty {
    pub id: String,
    pub scopes: Vec<Poe2MapScope>,
    /// `YIELD`, `TIER`, `STATE`, `RARITY`, `TYPE`.
    pub group: String,
    /// `NUMBER`, `FLAG`, `RANGE`.
    pub kind: String,
    /// `%` или пусто: что идёт за числом.
    pub unit: String,
    pub label: Poe2PropertyText,
    pub lines: Poe2PropertyLines,
    pub sort_order: i32,
    pub search: Poe2LocalizedSearch,
}

#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2MapSearch {
    pub game_strings_patch: String,
    pub mods: Vec<Poe2MapMod>,
    pub properties: Vec<Poe2MapProperty>,
}

pub fn parse(bytes: &[u8]) -> Result<Poe2MapSearch, String> {
    serde_json::from_slice(bytes).map_err(|e| format!("{FILE} PoE2 не разобран: {e}"))
}

/// Данные вкладки «RegEx карт» PoE2. `None` — в наборе нет `map-search.json`; ошибка — файл
/// есть, но не прочитан.
#[tauri::command]
pub fn poe2_catalog_map_search(service: State<Poe2DatasetService>) -> Result<Option<Poe2MapSearch>, String> {
    service.catalog().and_then(|c| c.map_search.clone()).transpose()
}
