//! Оценка редкой или волшебной вещи в Price check поиском на трейде — вместо poeprices.info (сервис
//! закрыт): лестница поисков, как у отслеживания цены билдов (`trade::ladder`), от строгой ступени к
//! мягкой; на первой, где нашлось хотя бы `MIN_MARKET` предложений, — 10 самых дешёвых, цена — как у
//! пула (shared/docs/build-price-tracking.md): самое дешёвое у каждого продавца, нижняя четверть.
//! Идёт с IP пользователя клиентом Price check (`LiveTradeService`), как ручной поиск. Одинаковый
//! поиск в той же лиге 10 минут берётся из памяти: повторная проверка той же вещи сайт не тратит.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};
use ts_rs::TS;

use super::ladder::ladder;
use super::live::{describe, parse_listings, LiveSearch, LiveTradeService, PAGE};
use super::query::TradeSearchSpec;
use crate::game::Game;
use crate::market::trade_client::{encode, TradeClient};

/// Меньше предложений (найдено или с ценой) — рынка нет, ступень ослабляется.
const MIN_MARKET: usize = 3;
/// Цена — эта доля дешёвых предложений: ниже — опечатки и приманки.
const QUANTILE: f64 = 0.25;
const CACHE_TTL: Duration = Duration::from_secs(10 * 60);
/// Дольше этого лимит сайта не ждём — ответ «подождите».
const MAX_WAIT: u64 = 6;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum EstimateStatus {
    Ok,
    /// Ни на одной ступени не нашлось достаточно предложений.
    NoMarket,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TradeEstimate {
    pub status: EstimateStatus,
    /// Цена в базовой валюте игры (chaos в PoE1, exalted в PoE2).
    pub price: Option<f64>,
    /// Самое дешёвое из учтённых.
    pub min: Option<f64>,
    /// Сколько предложений нашёл сайт на этой ступени.
    pub total: u32,
    /// Скольких продавцов учли (с ценой в известной валюте).
    pub sampled: u32,
    /// Ступень: 0 — все моды, дальше — суммы и главные моды.
    pub level: u32,
    pub levels: u32,
    /// Выдача ступени — лоты для колонки рядом.
    pub search: LiveSearch,
    /// Из памяти, без запросов к сайту.
    pub cached: bool,
}

type CacheKey = (String, String);

static CACHE: LazyLock<Mutex<HashMap<CacheKey, (Instant, TradeEstimate)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Оценивается ли вещь лестницей: редкая или волшебная (не уникальная), не карта, не путевой камень,
/// не табличка, не кластерный самоцвет, есть хотя бы один собственный мод (не неотъемлемый, не
/// зачарование, не руна) с фильтром сайта: по одному неотъемлемому ищется любая база этого типа.
pub fn estimable(spec: &TradeSearchSpec) -> bool {
    let category = spec.category.as_deref().unwrap_or("");
    spec.name.is_none()
        && spec.map_tier.is_none()
        && spec.rarity.as_deref() != Some("unique")
        && category != "jewel.cluster"
        && !category.starts_with("map")
        && spec.mods.iter().any(|m| m.enabled && m.stat_id.is_some() && own_mod(m))
}

fn own_mod(m: &super::query::SpecMod) -> bool {
    use item_parser_poe2::Poe2ModKind as K2;
    match m.poe2_kind {
        Some(kind) => matches!(kind, K2::Explicit | K2::Desecrated | K2::Fractured | K2::Crafted),
        None => m.kind == pob_parser::PobModKind::Explicit,
    }
}

/// Оценить вещь по спецификации её поиска (умолчания Price check). `None` — вещь так не оценивается.
#[tauri::command]
pub async fn trade_estimate(app: AppHandle, spec: TradeSearchSpec, league: String) -> Result<Option<TradeEstimate>, String> {
    if !estimable(&spec) {
        return Ok(None);
    }
    tauri::async_runtime::spawn_blocking(move || estimate(&app, &spec, &league).map(Some)).await.map_err(|e| e.to_string())?
}

fn estimate(app: &AppHandle, spec: &TradeSearchSpec, league: &str) -> Result<TradeEstimate, String> {
    let steps = ladder(spec);
    let key = (league.to_string(), serde_json::to_string(&steps).unwrap_or_default());
    // Клиент — до памяти: окно и оверлей просят одну и ту же оценку разом, второй ждёт первого и
    // берёт её из памяти.
    let service = app.state::<LiveTradeService>();
    let mut client = service.0.lock().unwrap();
    {
        let mut cache = CACHE.lock().unwrap();
        cache.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
        if let Some((_, found)) = cache.get(&key) {
            return Ok(TradeEstimate { cached: true, ..found.clone() });
        }
    }
    let game = spec.game;
    let levels = steps.len() as u32;
    let mut last: Option<TradeEstimate> = None;
    for (level, payload) in steps.iter().enumerate() {
        wait_for(&client, "trade-search-request-limit")?;
        let found = client.search_in(game, league, payload).map_err(describe)?;
        let url = match game {
            Game::Poe1 => format!("https://www.pathofexile.com/trade/search/{}/{}", encode(league), found.id),
            Game::Poe2 => format!("https://www.pathofexile.com/trade2/search/poe2/{}/{}", encode(league), found.id),
        };
        let mut raw = Vec::new();
        // Лоты нужны и последней ступени без рынка — показать, что всё-таки нашлось.
        let final_step = level + 1 == steps.len();
        if !found.result.is_empty() && (found.total as usize >= MIN_MARKET || final_step) {
            wait_for(&client, "trade-fetch-request-limit")?;
            raw = client.fetch_in(game, &found.result[..found.result.len().min(PAGE)], &found.id).map_err(describe)?;
        }
        let listings = parse_listings(app, &raw, game);
        let (price, min, sampled) = quote(&raw, &listings);
        let enough = found.total as usize >= MIN_MARKET && sampled >= MIN_MARKET;
        let result = TradeEstimate {
            status: if enough { EstimateStatus::Ok } else { EstimateStatus::NoMarket },
            price: price.filter(|_| enough),
            min,
            total: found.total,
            sampled: sampled as u32,
            level: level as u32,
            levels,
            search: LiveSearch { query_id: found.id, total: found.total, ids: found.result, listings, url },
            cached: false,
        };
        if enough {
            last = Some(result);
            break;
        }
        last = Some(result);
    }
    let result = last.ok_or("нечего искать")?;
    CACHE.lock().unwrap().insert(key, (Instant::now(), result.clone()));
    Ok(result)
}

/// Подождать лимит сайта, если ждать недолго; иначе — «подождите N с».
fn wait_for(client: &TradeClient, policy: &str) -> Result<(), String> {
    match client.wait_strict(policy) {
        0 => Ok(()),
        wait if wait <= MAX_WAIT => {
            thread::sleep(Duration::from_secs(wait));
            Ok(())
        }
        wait => Err(format!("лимит запросов сайта торговли — подождите {wait} с")),
    }
}

/// Нижняя четверть самых дешёвых у каждого продавца, минимум и сколько продавцов учтено. Цены —
/// уже в базовой валюте (`LivePrice.chaos`); валюта без курса не учитывается.
fn quote(raw: &[Value], listings: &[super::live::LiveListing]) -> (Option<f64>, Option<f64>, usize) {
    let mut by_seller: HashMap<String, f64> = HashMap::new();
    let mut anonymous: Vec<f64> = Vec::new();
    for listing in listings {
        let Some(value) = listing.price.as_ref().and_then(|p| p.chaos).filter(|v| *v > 0.0) else { continue };
        let seller = raw
            .iter()
            .find(|e| e.get("id").and_then(Value::as_str) == Some(listing.id.as_str()))
            .and_then(|e| e.pointer("/listing/account/name"))
            .and_then(Value::as_str);
        match seller {
            Some(name) => {
                let known = by_seller.entry(name.to_string()).or_insert(value);
                *known = known.min(value);
            }
            None => anonymous.push(value),
        }
    }
    let mut prices: Vec<f64> = by_seller.into_values().chain(anonymous).collect();
    prices.sort_by(f64::total_cmp);
    if prices.is_empty() {
        return (None, None, 0);
    }
    let at = ((QUANTILE * prices.len() as f64).ceil() as usize).max(1) - 1;
    let round = |v: f64| (v * 100.0).round() / 100.0;
    (Some(round(prices[at])), Some(round(prices[0])), prices.len())
}
