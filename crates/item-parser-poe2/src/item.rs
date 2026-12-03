//! Результат разбора текста предмета PoE2. Названия — как в клиенте игры (английские или русские):
//! сопоставление со справочником PoE2 делает приложение.

use item_parser::{Language, Rarity};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Вид свойства. Совпадает с разделами статов trade2 (`explicit`, `implicit`, `enchant`, `rune`,
/// `desecrated`, `fractured`, `crafted`, `skill`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Poe2ModKind {
    /// `(enchant)`, заголовки `Enhancement` и `Corruption Enhancement`.
    Enchant,
    Implicit,
    Explicit,
    /// Свойство вставленной руны, ядра или идола: `(rune)`.
    Rune,
    /// Руна, добавленная сверх гнёзд: `(added rune)`.
    AddedRune,
    Desecrated,
    Fractured,
    Crafted,
    /// `Grants Skill: Level 18 Cackling Companions`.
    Skill,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Poe2Affix {
    Prefix,
    Suffix,
}

/// Свойство: одна или несколько строк, из расширенного описания (Ctrl+Alt+C).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2Mod {
    pub kind: Poe2ModKind,
    pub affix: Option<Poe2Affix>,
    /// Название из заголовка: `"Electrocuting"`.
    pub name: Option<String>,
    pub tier: Option<u32>,
    /// Уникальное свойство (`Unique Modifier`, `Vaal Unique Modifier`).
    pub unique: bool,
    /// Строки без пометок (`(rune)`, `— Unscalable Value`), значения с диапазонами как в игре.
    pub lines: Vec<String>,
}

/// Урон «от–до».
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2DamageRange {
    pub min: f64,
    pub max: f64,
}

/// Свойства оружия, как их показывает игра (качество и местные свойства учтены).
#[derive(Debug, Clone, Default, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2WeaponProps {
    pub physical: Option<Poe2DamageRange>,
    pub fire: Option<Poe2DamageRange>,
    pub cold: Option<Poe2DamageRange>,
    pub lightning: Option<Poe2DamageRange>,
    pub chaos: Option<Poe2DamageRange>,
    /// Шанс критического попадания, %.
    pub crit_chance: Option<f64>,
    pub attacks_per_second: Option<f64>,
    /// Арбалет: время перезарядки, с.
    pub reload_time: Option<f64>,
}

/// Защита: броня, уклонение, энергощит, блок.
#[derive(Debug, Clone, Default, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2DefenceProps {
    pub armour: Option<u32>,
    pub evasion: Option<u32>,
    pub energy_shield: Option<u32>,
    /// Шанс блока щита, %.
    pub block: Option<u32>,
}

/// Свойства путевого камня (`Pack Size: +34%`…), в процентах; воскрешения — числом.
#[derive(Debug, Clone, Default, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WaystoneProps {
    pub revives: Option<u32>,
    pub pack_size: Option<u32>,
    pub magic_monsters: Option<u32>,
    pub rare_monsters: Option<u32>,
    pub drop_chance: Option<u32>,
    pub item_rarity: Option<u32>,
    pub monster_rarity: Option<u32>,
    pub effectiveness: Option<u32>,
}

/// Требования строки `Requires:`; 0 — нет требования.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2Requirements {
    pub level: u32,
    pub str: u32,
    pub dex: u32,
    pub int: u32,
}

/// Предмет PoE2, как его описывает текст из игры.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Poe2ParsedItem {
    pub language: Language,
    /// Класс как в игре: `Crossbows`, `Нательные доспехи`. У мета-камней игра строку класса не пишет.
    pub item_class: Option<String>,
    pub rarity: Rarity,
    /// Имя: у уникального и редкого — собственное, у остальных — название предмета без
    /// `Superior` / `Exceptional`.
    pub name: String,
    /// База — вторая строка у опознанных редких и уникальных; у остальных `null`.
    pub base_type: Option<String>,
    pub item_level: Option<u32>,
    pub quality: Option<u32>,
    /// Уровень камня или неогранённого камня (`Uncut Skill Gem (Level 19)`).
    pub gem_level: Option<u32>,
    pub stack_size: Option<u32>,
    /// Гнёзда под руны (`Sockets: S S`).
    pub rune_sockets: Option<u32>,
    /// Гнёзда камня (`Sockets: G G G`).
    pub gem_sockets: Option<u32>,
    /// Тир путевого камня: `Waystone (Tier 14)`.
    pub waystone_tier: Option<u32>,
    /// Табличка: `17 uses remaining`.
    pub uses_remaining: Option<u32>,
    pub spirit: Option<u32>,
    pub requirements: Option<Poe2Requirements>,
    pub corrupted: bool,
    pub twice_corrupted: bool,
    pub sanctified: bool,
    pub fractured: bool,
    pub mirrored: bool,
    pub unmodifiable: bool,
    pub unidentified: bool,
    /// `Unidentified (Tier 4)`.
    pub unidentified_tier: Option<u32>,
    pub weapon: Option<Poe2WeaponProps>,
    pub defence: Option<Poe2DefenceProps>,
    pub waystone: Option<WaystoneProps>,
    pub mods: Vec<Poe2Mod>,
    /// `Note: ~b/o 10 divine`.
    pub note: Option<String>,
}

impl Poe2ParsedItem {
    /// Свойства вида `kind`.
    pub fn mods_of(&self, kind: Poe2ModKind) -> impl Iterator<Item = &Poe2Mod> {
        self.mods.iter().filter(move |m| m.kind == kind)
    }
}
