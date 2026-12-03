//! Разбор текста предмета Path of Exile 2, скопированного из игры (Ctrl+Alt+C), английский и
//! русский клиент. План — shared/docs/poe2-research.md, 1.6 и фаза P4.
//!
//! Справочника у парсера нет: названия остаются как в клиенте, сопоставление — в приложении.
//! Язык, редкость и ошибки — общие с PoE1 (`item_parser`).

mod item;
mod parse;
mod strings;

pub use item::{
    Poe2Affix, Poe2DamageRange, Poe2DefenceProps, Poe2Mod, Poe2ModKind, Poe2ParsedItem, Poe2Requirements, Poe2WeaponProps, WaystoneProps,
};
pub use item_parser::{Language, ParseError, Rarity};
pub use parse::parse;
