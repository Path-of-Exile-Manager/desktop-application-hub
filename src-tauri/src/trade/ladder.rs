//! Лестница поисков редкой или волшебной вещи: все моды → суммы и 4 главных → суммы и 2 главных.
//! Общая для отслеживания цены билдов (сервер ищет её ступенями) и оценки в Price check
//! (`trade::estimate`): одинаковые вещи дают одинаковые поиски.

use serde_json::Value;

use super::query::{build_query, TradeSearchSpec};

/// Три поиска от строгого к мягкому; одинаковые схлопываются.
pub fn ladder(spec: &TradeSearchSpec) -> Vec<Value> {
    let mut steps: Vec<Value> = Vec::new();
    for keep in [None, Some(4), Some(2)] {
        let mut step = spec.clone();
        if let Some(keep) = keep {
            step.use_pseudo = true;
            let mut ranked: Vec<usize> = step
                .mods
                .iter()
                .enumerate()
                .filter(|(_, m)| m.enabled && m.stat_id.is_some() && m.pseudo.is_none())
                .map(|(i, _)| i)
                .collect();
            ranked.sort_by_key(|&i| std::cmp::Reverse(importance(&step.mods[i].line)));
            for &i in ranked.iter().skip(keep) {
                step.mods[i].enabled = false;
            }
        }
        if let Ok(payload) = build_query(&step)
            && !steps.contains(&payload)
        {
            steps.push(payload);
        }
    }
    steps
}

/// Насколько мод решает цену вещи: при ослаблении поиска остаются самые важные.
fn importance(line: &str) -> u32 {
    let l = line.to_lowercase();
    let has = |words: &[&str]| words.iter().all(|w| l.contains(w));
    // PoE2 пишет «to Level of all … Skills», «Critical Damage Bonus», «Critical Hit Chance».
    if has(&["to level of", "gem"]) || has(&["to level of all", "skills"]) {
        100
    } else if has(&["maximum life"]) {
        90
    } else if has(&["energy shield"]) {
        85
    } else if has(&["movement speed"]) {
        80
    } else if has(&["physical damage"]) || has(&["adds", "damage"]) {
        75
    } else if has(&["critical strike multiplier"]) || has(&["critical damage bonus"]) {
        70
    } else if has(&["critical strike chance"]) || has(&["critical hit chance"]) {
        65
    } else if has(&["spirit"]) {
        62
    } else if has(&["attack speed"]) || has(&["cast speed"]) {
        60
    } else if has(&["damage"]) {
        50
    } else if has(&["resistance"]) {
        40
    } else if has(&["strength"]) || has(&["dexterity"]) || has(&["intelligence"]) || has(&["attributes"]) {
        30
    } else {
        10
    }
}
