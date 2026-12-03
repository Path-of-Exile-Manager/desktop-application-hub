//! Оценка предмета PoE2 по тексту из игры: разбор (`item_parser_poe2`) → запись справочника PoE2 →
//! ключ варианта → цена текущей лиги PoE2 (в exalted) → спецификация поиска на trade2
//! (shared/docs/poe2-research.md, фаза P4). Как `appraise.rs` PoE1, но варианты цен PoE2 проще:
//! только редкость таблички (`variant=Rare`); уровень неогранённого камня и тир путевого камня —
//! в названии записи справочника.

use item_parser_poe2::{Poe2ParsedItem, Rarity};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use ts_rs::TS;

use super::catalog::{Poe2Catalog, Poe2CatalogItem, Poe2ItemKind};
use super::dataset::Poe2DatasetService;
use super::trade::appraisal_spec;
use crate::appraise::PriceMatch;
use crate::dataset::model::{ItemRarity, ReleaseState};
use crate::dataset::normalize;
use crate::prices::{Poe2PricesService, Price};
use crate::trade::query::TradeSearchSpec;

pub const EVENT: &str = "poe2-item-appraised";

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2Appraisal {
    pub item: Poe2ParsedItem,
    /// Запись справочника PoE2; `null` — предмет не найден.
    pub catalog_item: Option<Poe2CatalogItem>,
    /// Сколько записей подошло по названию.
    pub candidates: u32,
    pub variant_key: Option<String>,
    /// Цена в exalted (поле `chaosValue` — базовая валюта игры).
    pub price: Option<Price>,
    pub price_match: Option<PriceMatch>,
    pub notes: Vec<String>,
    /// Что искать на trade2; `null` — предмета нет в справочнике.
    pub trade_spec: Option<TradeSearchSpec>,
}

/// Последняя оценка PoE2 — для окна, открытого позже события.
#[derive(Default)]
pub struct LastPoe2Appraisal(pub std::sync::Mutex<Option<Poe2Appraisal>>);

pub fn appraise(app: &AppHandle, text: &str) -> Result<Poe2Appraisal, String> {
    let item = item_parser_poe2::parse(text).map_err(|e| e.to_string())?;
    let catalog = app.state::<Poe2DatasetService>().catalog().ok_or("справочник PoE2 ещё не загружен")?;
    let prices = app.state::<Poe2PricesService>();
    let mut appraisal = appraise_item(&catalog, &|id: &str| prices.variants(id), item);
    appraisal.trade_spec = appraisal_spec(&catalog, &appraisal);
    Ok(appraisal)
}

pub fn appraise_item(catalog: &Poe2Catalog, prices: &dyn Fn(&str) -> Vec<Price>, item: Poe2ParsedItem) -> Poe2Appraisal {
    let mut notes = Vec::new();
    let (lookup_name, mut found) = find(catalog, &item, &mut notes);
    // Одинаковые названия: класс из текста, затем запись с ценой, затем выпускаемая.
    if found.len() > 1
        && let Some(class_id) = item.item_class.as_deref().and_then(|c| catalog.class_id_by_name(c))
    {
        let same_class: Vec<&Poe2CatalogItem> = found.iter().copied().filter(|c| c.class_id == class_id).collect();
        if !same_class.is_empty() {
            found = same_class;
        }
    }
    let candidates = found.len() as u32;
    found.sort_by_key(|c| (prices(&c.id).is_empty(), c.release_state != ReleaseState::Released));
    let Some(matched) = found.first().copied().cloned() else {
        notes.push(format!("в справочнике PoE2 нет «{lookup_name}»"));
        return Poe2Appraisal { item, catalog_item: None, candidates: 0, variant_key: None, price: None, price_match: None, notes, trade_spec: None };
    };
    if candidates > 1 {
        notes.push(format!("одно название у {candidates} записей справочника — взята та, у которой есть цена"));
    }

    let key = variant_key(&item, &matched);
    let variants = prices(&matched.id);
    let exact = variants.iter().find(|p| p.variant_key == key).cloned();
    let (price, price_match) = match exact {
        Some(p) => (Some(p), Some(PriceMatch::Exact)),
        // Варианта нет (табличка другой редкости) — простой предмет или любой вариант.
        None => match variants.iter().find(|p| p.variant_key.is_empty()).or(variants.first()).cloned() {
            Some(p) => {
                notes.push(format!(
                    "точной цены варианта «{}» нет — взят «{}»",
                    if key.is_empty() { "обычный" } else { &key },
                    if p.variant_key.is_empty() { "обычный" } else { &p.variant_key }
                ));
                (Some(p), Some(PriceMatch::Nearest))
            }
            None => {
                notes.push("в текущей лиге цены на предмет нет".into());
                (None, None)
            }
        },
    };
    Poe2Appraisal { item, catalog_item: Some(matched), candidates, variant_key: Some(key), price, price_match, notes, trade_spec: None }
}

/// Записи справочника по тексту предмета; первое — название, по которому искали. Таблички до 0.4
/// звались «Ritual Precursor Tablet» — сейчас «Ritual Tablet»: старое имя ищется по новому.
fn find<'a>(catalog: &'a Poe2Catalog, item: &Poe2ParsedItem, notes: &mut Vec<String>) -> (String, Vec<&'a Poe2CatalogItem>) {
    let (name, found) = find_named(catalog, item, notes);
    if found.is_empty() && name.contains(" Precursor Tablet") {
        let renamed = name.replace(" Precursor Tablet", " Tablet");
        let found = catalog.find_by_name(&renamed).into_iter().filter(|c| c.rarity == ItemRarity::Normal).collect();
        return (renamed, found);
    }
    (name, found)
}

fn find_named<'a>(catalog: &'a Poe2Catalog, item: &Poe2ParsedItem, notes: &mut Vec<String>) -> (String, Vec<&'a Poe2CatalogItem>) {
    let by_rarity = |list: Vec<&'a Poe2CatalogItem>, rarity: ItemRarity| list.into_iter().filter(|c| c.rarity == rarity).collect::<Vec<_>>();
    match item.rarity {
        Rarity::Unique if !item.unidentified => {
            let mut found = by_rarity(catalog.find_by_name(&item.name), ItemRarity::Unique);
            if found.len() > 1
                && let Some(base) = &item.base_type
            {
                let base = normalize(base);
                let on_base: Vec<&Poe2CatalogItem> = found
                    .iter()
                    .copied()
                    .filter(|u| {
                        u.base_id.as_deref().and_then(|b| catalog.get(b)).is_some_and(|b| {
                            normalize(&b.name.en) == base || b.name.ru.as_deref().map(normalize).as_deref() == Some(base.as_str())
                        })
                    })
                    .collect();
                if !on_base.is_empty() {
                    found = on_base;
                }
            }
            (item.name.clone(), found)
        }
        Rarity::Unique => {
            notes.push("уникальный не опознан — показана цена базы".into());
            let base = item.base_type.clone().unwrap_or_else(|| item.name.clone());
            (base.clone(), by_rarity(catalog.find_by_name(&base), ItemRarity::Normal))
        }
        Rarity::Magic => {
            let found = catalog.find_base_in(&item.name);
            if !found.is_empty() {
                notes.push("волшебный — цена базы".into());
            }
            (item.name.clone(), found)
        }
        Rarity::Rare => {
            let base = item.base_type.clone().unwrap_or_else(|| item.name.clone());
            notes.push("редкий — цену решают моды: вещь оценивает поиск на trade2".into());
            (base.clone(), by_rarity(catalog.find_by_name(&base), ItemRarity::Normal))
        }
        _ => (item.name.clone(), by_rarity(catalog.find_by_name(&item.name), ItemRarity::Normal)),
    }
}

/// Ключ варианта цены PoE2: у табличек — редкость (`variant=Rare`), как у poe.ninja; у остальных пусто.
fn variant_key(item: &Poe2ParsedItem, entry: &Poe2CatalogItem) -> String {
    if entry.kind != Poe2ItemKind::Tablet || entry.rarity == ItemRarity::Unique {
        return String::new();
    }
    let rarity = match item.rarity {
        Rarity::Magic => "Magic",
        Rarity::Rare => "Rare",
        _ => "Normal",
    };
    format!("variant={rarity}")
}

/// Оценка текста предмета PoE2 (страница «Режим разработки», захват предмета).
#[tauri::command]
pub async fn poe2_item_appraise(app: AppHandle, text: String) -> Result<Poe2Appraisal, String> {
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || appraise(&handle, &text)).await.map_err(|e| e.to_string())?;
    if let Ok(appraisal) = &result {
        publish(&app, appraisal.clone());
    }
    result
}

/// Сохраняет оценку последней и рассылает событие `poe2-item-appraised`.
pub fn publish(app: &AppHandle, appraisal: Poe2Appraisal) {
    *app.state::<LastPoe2Appraisal>().0.lock().unwrap() = Some(appraisal.clone());
    let _ = app.emit(EVENT, appraisal);
}

#[tauri::command]
pub fn poe2_item_last_appraisal(last: State<LastPoe2Appraisal>) -> Option<Poe2Appraisal> {
    last.0.lock().unwrap().clone()
}
