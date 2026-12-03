//! Образцы текста предметов PoE2. Английские — фикстуры Exiled Exchange 2
//! (`renderer/specs/Parser/items.ts`, MIT, Copyright (c) 2020 Alexander Drozdov; THIRD-PARTY-NOTICES.md),
//! русские — тексты игроков из shared/docs/poe2-research.md (1.6).

use item_parser_poe2::{parse, Language, Poe2Affix, Poe2DamageRange, Poe2Mod, Poe2ModKind, Poe2ParsedItem, Poe2Requirements, Rarity};

fn item(text: &str) -> Poe2ParsedItem {
    parse(text).unwrap_or_else(|e| panic!("не разобрался: {e}\n{text}"))
}

fn kinds(item: &Poe2ParsedItem) -> Vec<Poe2ModKind> {
    item.mods.iter().map(|m| m.kind).collect()
}

fn affixes(item: &Poe2ParsedItem, affix: Poe2Affix) -> usize {
    item.mods.iter().filter(|m| m.affix == Some(affix)).count()
}

fn find<'a>(item: &'a Poe2ParsedItem, line: &str) -> &'a Poe2Mod {
    item.mods.iter().find(|m| m.lines.iter().any(|l| l == line)).unwrap_or_else(|| panic!("нет строки «{line}»: {:#?}", item.mods))
}

fn range(min: f64, max: f64) -> Option<Poe2DamageRange> {
    Some(Poe2DamageRange { min, max })
}

fn req(level: u32, str: u32, dex: u32, int: u32) -> Option<Poe2Requirements> {
    Some(Poe2Requirements { level, str, dex, int })
}

#[test]
fn normal_item() {
    let it = item(
        "Item Class: Helmets
Rarity: Normal
Superior Divine Crown
--------
Quality: +9% (augmented)
Armour: 174 (augmented)
Energy Shield: 60 (augmented)
--------
Requires: Level 75, 67 (augmented) Str, 67 (augmented) Int
--------
Item Level: 81
",
    );
    assert_eq!(it.language, Language::En);
    assert_eq!(it.item_class.as_deref(), Some("Helmets"));
    assert_eq!(it.rarity, Rarity::Normal);
    assert_eq!(it.name, "Divine Crown");
    assert_eq!(it.base_type, None);
    assert_eq!(it.quality, Some(9));
    assert_eq!(it.item_level, Some(81));
    let d = it.defence.clone().unwrap();
    assert_eq!((d.armour, d.energy_shield), (Some(174), Some(60)));
    assert_eq!(it.requirements, req(75, 67, 0, 67));
}

#[test]
fn magic_item() {
    let it = item(
        "Item Class: Two Hand Maces
Rarity: Magic
Crackling Temple Maul of the Brute
--------
Physical Damage: 35-72
Lightning Damage: 1-50 (lightning)
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Requires: Level 28, 57 (augmented) Str
--------
Item Level: 32
--------
{ Prefix Modifier \"Crackling\" (Tier: 7) — Damage, Elemental, Lightning, Attack }
Adds 1(1-4) to 50(46-66) Lightning Damage
{ Suffix Modifier \"of the Brute\" (Tier: 8) — Attribute }
+8(5-8) to Strength
",
    );
    assert_eq!(it.name, "Crackling Temple Maul of the Brute");
    let w = it.weapon.clone().unwrap();
    assert_eq!(w.physical, range(35.0, 72.0));
    assert_eq!(w.lightning, range(1.0, 50.0));
    assert_eq!((w.crit_chance, w.attacks_per_second), (Some(5.0), Some(1.2)));
    assert_eq!(it.requirements, req(28, 57, 0, 0));
    let crackling = find(&it, "Adds 1(1-4) to 50(46-66) Lightning Damage");
    assert_eq!(
        (crackling.kind, crackling.affix, crackling.name.as_deref(), crackling.tier),
        (Poe2ModKind::Explicit, Some(Poe2Affix::Prefix), Some("Crackling"), Some(7))
    );
    assert_eq!(affixes(&it, Poe2Affix::Suffix), 1);
}

#[test]
fn rare_bow_with_elemental_damage() {
    let it = item(
        "Item Class: Bows
Rarity: Rare
Oblivion Strike
Rider Bow
--------
Physical Damage: 36-61
Elemental Damage: 27-36 (fire), 9-13 (cold), 5-82 (lightning)
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Requires: Level 51, 103 (augmented) Dex
--------
Item Level: 80
--------
{ Prefix Modifier \"Shocking\" (Tier: 4) — Damage, Elemental, Lightning, Attack }
Adds 5(1-5) to 82(62-89) Lightning Damage
{ Prefix Modifier \"Scorching\" (Tier: 5) — Damage, Elemental, Fire, Attack }
Adds 27(20-30) to 36(31-46) Fire Damage
{ Prefix Modifier \"Icy\" (Tier: 8) — Damage, Elemental, Cold, Attack }
Adds 9(6-9) to 13(10-15) Cold Damage
{ Suffix Modifier \"of Radiance\" (Tier: 1) — Attack }
+57(41-60) to Accuracy Rating
15% increased Light Radius
",
    );
    assert_eq!((it.name.as_str(), it.base_type.as_deref()), ("Oblivion Strike", Some("Rider Bow")));
    let w = it.weapon.clone().unwrap();
    assert_eq!((w.fire, w.cold, w.lightning), (range(27.0, 36.0), range(9.0, 13.0), range(5.0, 82.0)));
    assert_eq!(it.requirements, req(51, 0, 103, 0));
    assert_eq!((affixes(&it, Poe2Affix::Prefix), affixes(&it, Poe2Affix::Suffix)), (3, 1));
    assert_eq!(find(&it, "15% increased Light Radius").lines.len(), 2);
}

#[test]
fn unique_item() {
    let it = item(
        "Item Class: Foci
Rarity: Unique
The Eternal Spark
Crystal Focus
--------
Energy Shield: 44 (augmented)
--------
Requires: Level 26, 43 (augmented) Int
--------
Item Level: 81
--------
{ Unique Modifier — Defences }
56(50-70)% increased Energy Shield
{ Unique Modifier — Mana }
40% increased Mana Regeneration Rate while stationary
{ Unique Modifier — Elemental, Lightning, Resistance }
+26(20-30)% to Lightning Resistance
{ Unique Modifier — Elemental, Lightning, Resistance }
+5% to Maximum Lightning Resistance
{ Unique Modifier — Mana }
40% increased Mana Regeneration Rate
--------
A flash of blue, a stormcloud's kiss,
her motionless dance the pulse of bliss
",
    );
    assert_eq!((it.name.as_str(), it.base_type.as_deref()), ("The Eternal Spark", Some("Crystal Focus")));
    assert_eq!(it.mods.len(), 5);
    assert!(it.mods.iter().all(|m| m.kind == Poe2ModKind::Explicit && m.unique && m.affix.is_none()));
}

#[test]
fn rare_with_implicit() {
    let it = item(
        "Item Class: Rings
Rarity: Rare
Rune Loop
Prismatic Ring
--------
Requires: Level 45
--------
Item Level: 79
--------
{ Implicit Modifier — Elemental, Fire, Cold, Lightning, Resistance }
+8(7-10)% to all Elemental Resistances
--------
{ Prefix Modifier \"Vaporous\" (Tier: 3) — Defences }
+143(124-151) to Evasion Rating
{ Suffix Modifier \"of the Wrestler\" (Tier: 7) — Attribute }
+12(9-12) to Strength
{ Suffix Modifier \"of Warmth\" (Tier: 3) — Mana }
8(8-12)% increased Mana Regeneration Rate
5% increased Light Radius
{ Suffix Modifier \"of the Penguin\" (Tier: 7) — Elemental, Cold, Resistance }
+15(11-15)% to Cold Resistance
",
    );
    assert_eq!(it.requirements, req(45, 0, 0, 0));
    assert_eq!(find(&it, "+8(7-10)% to all Elemental Resistances").kind, Poe2ModKind::Implicit);
    assert_eq!((affixes(&it, Poe2Affix::Prefix), affixes(&it, Poe2Affix::Suffix)), (1, 3));
}

#[test]
fn uncut_gems() {
    for (text, name, level) in [
        (
            "Item Class: Uncut Skill Gems\nRarity: Currency\nUncut Skill Gem (Level 19)\n--------\nCreates a Skill Gem or Level an existing gem to level 19\n--------\nRight Click to engrave a Skill Gem.\n",
            "Uncut Skill Gem (Level 19)",
            19,
        ),
        (
            "Item Class: Uncut Spirit Gems\nRarity: Currency\nUncut Spirit Gem (Level 16)\n--------\nCreates a Persistent Buff Skill Gem or Level an existing gem to Level 16\n--------\nRight Click to engrave a Persistent Buff Skill Gem.\n",
            "Uncut Spirit Gem (Level 16)",
            16,
        ),
        (
            "Item Class: Uncut Support Gems\nRarity: Currency\nUncut Support Gem (Level 5)\n--------\nCreates a Support Gem\n--------\nRight Click to engrave a Support Gem.\n",
            "Uncut Support Gem (Level 5)",
            5,
        ),
    ] {
        let it = item(text);
        assert_eq!(it.rarity, Rarity::Currency);
        assert_eq!(it.name, name);
        assert_eq!(it.gem_level, Some(level));
        assert!(it.mods.is_empty());
    }
}

#[test]
fn meta_gem_without_item_class() {
    let it = item(
        "Rarity: Gem
Mirage Archer
--------
Buff, Persistent, Trigger, Duration, Meta
Level: 14
Reservation: 60 Spirit
--------
Requires: Level 58, 103 Dex
Requires: Spear, Bow, Crossbow
--------
Sockets: G G G G
--------
While active, dodge rolling will create a Mirage that uses socketed ranged Attacks for a short duration, then vanish.
--------
Support
--------
Mirages deal 30% less Damage
Socketed Skills cannot consume Charges
--------
Mirage
--------
Cooldown Time: 10.00s
--------
Mirage duration is 5.7 seconds
--------
Place one or more Skill Gems into this Meta Gem's sockets in the Skills Panel. The socketed Skills will be incorporated into the Meta Gem's effect.
",
    );
    assert_eq!(it.item_class, None);
    assert_eq!((it.rarity, it.name.as_str()), (Rarity::Gem, "Mirage Archer"));
    assert_eq!(it.gem_level, Some(14));
    assert_eq!(it.gem_sockets, Some(4));
    assert_eq!(it.requirements, req(58, 0, 103, 0));
}

#[test]
fn high_damage_crossbow() {
    let it = item(
        "Item Class: Crossbows
Rarity: Rare
Dragon Core
Siege Crossbow
--------
Quality: +29% (augmented)
Physical Damage: 414-1,043 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 2.07 (augmented)
Reload Time: 0.60 (augmented)
--------
Requires: Level 79, 89 (unmet) Str, 89 Dex
--------
Sockets: S S
--------
Item Level: 82
--------
36% increased Physical Damage (rune)
--------
{ Implicit Modifier }
Grenade Skills Fire an additional Projectile
--------
{ Prefix Modifier \"Merciless\" (Tier: 1) — Damage, Physical, Attack }
173(170-179)% increased Physical Damage
{ Prefix Modifier \"Dictator's\" (Tier: 1) — Damage, Physical, Attack }
78(75-79)% increased Physical Damage
+175(175-200) to Accuracy Rating
{ Prefix Modifier \"Flaring\" (Tier: 1) — Damage, Physical, Attack }
Adds 54(37-55) to 94(63-94) Physical Damage (desecrated)
{ Suffix Modifier \"of Infamy\" — Attack, Speed }
25(23-25)% increased Attack Speed (fractured)
{ Suffix Modifier \"of the Sniper\" (Tier: 1) }
+7 to Level of all Projectile Skills
{ Suffix Modifier \"of Bursting\" (Tier: 1) — Attack }
Loads 2 additional bolts
--------
Fractured Item
",
    );
    let w = it.weapon.clone().unwrap();
    assert_eq!(w.physical, range(414.0, 1043.0));
    assert_eq!((w.attacks_per_second, w.reload_time), (Some(2.07), Some(0.6)));
    assert_eq!(it.quality, Some(29));
    assert_eq!(it.rune_sockets, Some(2));
    assert_eq!(it.requirements, req(79, 89, 89, 0));
    assert!(it.fractured);
    assert_eq!(find(&it, "36% increased Physical Damage").kind, Poe2ModKind::Rune);
    assert_eq!(find(&it, "Grenade Skills Fire an additional Projectile").kind, Poe2ModKind::Implicit);
    let flaring = find(&it, "Adds 54(37-55) to 94(63-94) Physical Damage");
    assert_eq!((flaring.kind, flaring.affix), (Poe2ModKind::Desecrated, Some(Poe2Affix::Prefix)));
    let infamy = find(&it, "25(23-25)% increased Attack Speed");
    assert_eq!((infamy.kind, infamy.tier), (Poe2ModKind::Fractured, None));
}

#[test]
fn armour_with_runes_and_note() {
    let it = item(
        "Item Class: Body Armours
Rarity: Rare
Hate Pelt
Soldier Cuirass
--------
Quality: +20% (augmented)
Armour: 3075 (augmented)
--------
Requires: Level 65, 121 (unmet) Str
--------
Sockets: S S S
--------
Item Level: 80
--------
54% increased Armour, Evasion and Energy Shield (rune)
--------
{ Prefix Modifier \"Impenetrable\" (Tier: 1) — Defences }
103(101-110)% increased Armour
{ Prefix Modifier \"Hardened\" (Tier: 1) — Defences }
+70(70-86) to Armour
41(39-42)% increased Armour
{ Prefix Modifier \"Unmoving\" (Tier: 2) — Defences }
+256(226-256) to Armour (desecrated)
{ Suffix Modifier \"of the Titan\" (Tier: 1) — Attribute }
+32(31-33) to Strength
{ Suffix Modifier \"of Allaying\" (Tier: 3) — Physical, Ailment }
48(50-46)% reduced Duration of Bleeding on You
{ Suffix Modifier \"of the Essence\" (Tier: 1) }
Hits against you have 44(40-50)% reduced Critical Damage Bonus
--------
Note: ~b/o 10 divine
",
    );
    assert_eq!(it.defence.as_ref().and_then(|d| d.armour), Some(3075));
    assert_eq!(it.rune_sockets, Some(3));
    assert_eq!(it.note.as_deref(), Some("~b/o 10 divine"));
    assert_eq!(find(&it, "54% increased Armour, Evasion and Energy Shield").kind, Poe2ModKind::Rune);
    assert_eq!(find(&it, "+256(226-256) to Armour").kind, Poe2ModKind::Desecrated);
    assert_eq!((affixes(&it, Poe2Affix::Prefix), affixes(&it, Poe2Affix::Suffix)), (3, 3));
}

#[test]
fn wand_with_granted_skill() {
    let it = item(
        "Item Class: Wands
Rarity: Rare
Doom Bite
Withered Wand
--------
Requires: Level 90 (unmet), 125 (augmented) Int
--------
Item Level: 82
--------
Grants Skill: Level 20 Chaos Bolt
--------
{ Prefix Modifier \"Malignant\" (Tier: 4) — Damage, Chaos }
71(65-74)% increased Chaos Damage
{ Prefix Modifier \"Frostbound\" (Tier: 1) — Damage, Elemental, Cold }
Gain 28(28-30)% of Damage as Extra Cold Damage
{ Suffix Modifier \"of the Hearth\" (Tier: 1) — Mana }
22(18-22)% increased Mana Regeneration Rate
15% increased Light Radius
{ Suffix Modifier \"of the Apt\" (Tier: 4) }
20% reduced Attribute Requirements
--------
Note: ~b/o 5 exalted
",
    );
    assert_eq!(it.requirements, req(90, 0, 0, 125));
    assert_eq!(find(&it, "Grants Skill: Level 20 Chaos Bolt").kind, Poe2ModKind::Skill);
    assert_eq!(it.note.as_deref(), Some("~b/o 5 exalted"));
}

#[test]
fn normal_shield() {
    let it = item(
        "Item Class: Shields
Rarity: Normal
Polished Targe
--------
Block chance: 25%
Armour: 71
Evasion Rating: 64
--------
Requires: Level 54, 42 Str, 42 Dex
--------
Item Level: 54
--------
Grants Skill: Raise Shield
--------
Note: ~b/o 1 aug
",
    );
    let d = it.defence.clone().unwrap();
    assert_eq!((d.block, d.armour, d.evasion), (Some(25), Some(71), Some(64)));
    assert_eq!(kinds(&it), vec![Poe2ModKind::Skill]);
}

#[test]
fn two_implicits() {
    let it = item(
        "Item Class: Belts
Rarity: Rare
Corpse Snare
Ornate Belt
--------
Requires: Level 59
--------
Item Level: 80
--------
{ Implicit Modifier }
14(15-10)% reduced Charm Charges used
{ Implicit Modifier — Charm }
Has 2(1-3) Charm Slots
--------
{ Prefix Modifier \"Transformative\" (Tier: 4) }
11(10-15)% increased Charm Effect Duration
{ Prefix Modifier \"Fecund\" (Tier: 1) — Life }
+161(150-174) to maximum Life
{ Suffix Modifier \"of the Volcano\" (Tier: 3) — Elemental, Fire, Resistance }
+32(31-35)% to Fire Resistance
{ Suffix Modifier \"of the Titan\" (Tier: 2) — Attribute }
+33(31-33) to Strength
{ Suffix Modifier \"of Steel Skin\" (Tier: 6) }
+94(73-97) to Stun Threshold
",
    );
    assert_eq!(it.mods_of(Poe2ModKind::Implicit).count(), 2);
    assert_eq!((affixes(&it, Poe2Affix::Prefix), affixes(&it, Poe2Affix::Suffix)), (2, 3));
}

#[test]
fn tablet() {
    let it = item(
        "Item Class: Tablet
Rarity: Rare
Planar Challenge
Delirium Precursor Tablet
--------
Item Level: 84
--------
{ Implicit Modifier }
Adds a Mirror of Delirium to a Map
17 uses remaining
--------
{ Prefix Modifier \"Breeding\" }
7(4-10)% increased Pack Size in Map
{ Prefix Modifier \"Teeming\" }
Map has 16(25-70)% increased Magic Monsters
{ Suffix Modifier \"of the Simulacrum\" (Tier: 1) }
6(10-30)% increased Stack size of Simulacrum Splinters found in Map
{ Suffix Modifier \"of Phobia\" (Tier: 1) }
Delirium Encounters in Map are 5(10-30)% more likely to spawn Unique Bosses
--------
Can be used in a personal Map Device to add modifiers to a Map.
--------
Corrupted
--------
Note: ~b/o 1 exalted
",
    );
    assert_eq!(it.base_type.as_deref(), Some("Delirium Precursor Tablet"));
    assert_eq!(it.uses_remaining, Some(17));
    assert_eq!(find(&it, "Adds a Mirror of Delirium to a Map").lines.len(), 1);
    assert!(it.corrupted);
    assert_eq!((affixes(&it, Poe2Affix::Prefix), affixes(&it, Poe2Affix::Suffix)), (2, 2));
}

#[test]
fn waystone() {
    let it = item(
        "Item Class: Waystones
Rarity: Rare
Blasted Control
Waystone (Tier 16)
--------
Revives Available: 0 (augmented)
Pack Size: +20% (augmented)
Magic Monsters: +30% (augmented)
Rare Monsters: +71% (augmented)
Waystone Drop Chance: +90% (augmented)
Item Rarity: +17% (augmented)
Monster Rarity: +32% (augmented)
Item Rarity: +17% (augmented)
Monster Effectiveness: +45% (augmented)
--------
Item Level: 79
--------
{ Prefix Modifier \"Painful\" (Tier: 1) }
30(26-30)% increased Monster Damage
{ Prefix Modifier \"Slowing\" (Tier: 1) }
Players are periodically Cursed with Temporal Chains — Unscalable Value
--------
Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.
--------
Corrupted
",
    );
    assert_eq!(it.base_type.as_deref(), Some("Waystone (Tier 16)"));
    assert_eq!(it.waystone_tier, Some(16));
    let w = it.waystone.clone().unwrap();
    assert_eq!((w.revives, w.pack_size, w.magic_monsters, w.rare_monsters), (Some(0), Some(20), Some(30), Some(71)));
    assert_eq!((w.drop_chance, w.item_rarity, w.monster_rarity, w.effectiveness), (Some(90), Some(17), Some(32), Some(45)));
    find(&it, "Players are periodically Cursed with Temporal Chains");
    assert!(it.corrupted);
}

#[test]
fn unidentified() {
    let boots = item(
        "Item Class: Boots
Rarity: Rare
Dunerunner Sandals
--------
Energy Shield: 58
--------
Requires: 78 (unmet) Intelligence
--------
Item Level: 68
--------
Unidentified
",
    );
    assert!(boots.unidentified);
    assert_eq!((boots.name.as_str(), boots.base_type.as_deref()), ("Dunerunner Sandals", None));
    assert_eq!(boots.requirements, req(0, 0, 0, 78));

    let ring = item(
        "Item Class: Rings
Rarity: Magic
Sapphire Ring
--------
Item Level: 54
--------
{ Implicit Modifier — Elemental, Cold, Resistance }
+23(20-30)% to Cold Resistance
--------
Unidentified (Tier 4)
",
    );
    assert!(ring.unidentified);
    assert_eq!(ring.unidentified_tier, Some(4));
}

#[test]
fn all_modifier_types() {
    let it = item(
        "Item Class: Crossbows
Rarity: Rare
Storm Core
Gemini Crossbow
--------
Quality: +20% (augmented)
Physical Damage: 74-231 (augmented)
Lightning Damage: 10-273 (lightning)
Critical Hit Chance: 5.00%
Attacks per Second: 1.89 (augmented)
Reload Time: 0.93 (augmented)
--------
Requires: Level 78, 89 Str, 89 Dex
--------
Sockets: S S
--------
Item Level: 80
--------
45% increased Elemental Damage with Attacks (enchant)
--------
18% increased Physical Damage (rune)
Gain 30 Mana per enemy killed (rune)
--------
{ Implicit Modifier — Attack }
Loads an additional bolt
--------
Grants Skill: Level 18 Cackling Companions
--------
{ Fractured Prefix Modifier \"Electrocuting\" (Tier: 2) — Damage, Elemental, Lightning, Attack }
Adds 10(1-16) to 273(239-300) Lightning Damage
{ Prefix Modifier \"Razor-sharp\" (Tier: 3) — Damage, Physical, Attack }
Adds 24(23-35) to 51(39-59) Physical Damage
{ Prefix Modifier \"Overpowering\" (Tier: 2) — Damage, Elemental, Attack }
109(100-119)% increased Elemental Damage with Attacks
{ Suffix Modifier \"of the Drought\" (Tier: 1) — Mana, Physical, Attack }
Leeches 7.59(7-7.9)% of Physical Damage as Mana
{ Desecrated Suffix Modifier \"of Siphoning\" (Tier: 3) — Mana }
Gain 21(21-27) Mana per enemy killed
{ Suffix Modifier \"of Acclaim\" (Tier: 1) — Attack, Speed }
18(17-19)% increased Attack Speed
--------
Corrupted
--------
Fractured Item
",
    );
    assert_eq!(find(&it, "45% increased Elemental Damage with Attacks").kind, Poe2ModKind::Enchant);
    assert_eq!(it.mods_of(Poe2ModKind::Rune).count(), 2);
    assert_eq!(find(&it, "Loads an additional bolt").kind, Poe2ModKind::Implicit);
    assert_eq!(find(&it, "Grants Skill: Level 18 Cackling Companions").kind, Poe2ModKind::Skill);
    let electrocuting = find(&it, "Adds 10(1-16) to 273(239-300) Lightning Damage");
    assert_eq!((electrocuting.kind, electrocuting.affix, electrocuting.tier), (Poe2ModKind::Fractured, Some(Poe2Affix::Prefix), Some(2)));
    let siphoning = find(&it, "Gain 21(21-27) Mana per enemy killed");
    assert_eq!((siphoning.kind, siphoning.affix), (Poe2ModKind::Desecrated, Some(Poe2Affix::Suffix)));
    assert!(it.corrupted && it.fractured);
}

#[test]
fn crafted_and_spirit() {
    let bow = item(
        "Item Class: Bows
Rarity: Rare
Oblivion Branch
Obliterator Bow
--------
Quality: +20% (augmented)
Physical Damage: 288-534 (augmented)
Fire Damage: 47-92 (fire)
Critical Hit Chance: 8.45% (augmented)
Attacks per Second: 1.27 (augmented)
--------
Requires: Level 78, 163 Dex
--------
Sockets: S S S
--------
Item Level: 80
--------
38% increased Physical Damage (rune)
Bow Attacks fire an additional Arrow (rune)
--------
{ Implicit Modifier }
50% reduced Projectile Range
--------
{ Crafted Suffix Modifier \"of Calamity\" (Tier: 3) — Attack, Critical }
+3.45(3.11-3.8)% to Critical Hit Chance
--------
Corrupted
",
    );
    assert_eq!(bow.weapon.as_ref().unwrap().fire, range(47.0, 92.0));
    assert_eq!(find(&bow, "+3.45(3.11-3.8)% to Critical Hit Chance").kind, Poe2ModKind::Crafted);

    let sceptre = item(
        "Item Class: Sceptres
Rarity: Rare
Skull Song
Shrine Sceptre
--------
Spirit: 152 (augmented)
--------
Requires: Level 72, 39 Str, 98 Int
--------
Sockets: S
--------
Item Level: 79
--------
Grants Skill: Level 17 Purity of Lightning
",
    );
    assert_eq!(sceptre.spirit, Some(152));
    assert_eq!(sceptre.rune_sockets, Some(1));
}

#[test]
fn charm() {
    let it = item(
        "Item Class: Charms
Rarity: Magic
Sprouting Silver Charm of the Bountiful
--------
Quality: +14% (augmented)
Lasts 3.40 (augmented) Seconds
Consumes 20 of 60 (augmented) Charges on use
Currently has 0 Charges
Your speed is unaffected by Slows
--------
Requires: Level 37
--------
Item Level: 80
--------
{ Implicit Modifier }
Used when you are affected by a Slow — Unscalable Value
--------
{ Prefix Modifier \"Sprouting\" (Tier: 5) — Charm, Life }
Recover 106(96-130) Life when Used
{ Suffix Modifier \"of the Bountiful\" (Tier: 3) }
51(47-54)% increased Charges
",
    );
    assert_eq!(it.quality, Some(14));
    assert_eq!(find(&it, "Used when you are affected by a Slow").kind, Poe2ModKind::Implicit);
    assert_eq!(it.mods.len(), 3);
}

#[test]
fn russian_armour() {
    let it = item(
        "Класс предмета: Нательные доспехи
Редкость: Обычный
Образцовый Золочёный доспех
--------
Броня: 261
Уклонение: 237
--------
Требуется: Уровень 62, 54 (unmet) Сила, 54 (unmet) Ловк
--------
Гнезда: S S S 
--------
Уровень предмета: 80
",
    );
    assert_eq!(it.language, Language::Ru);
    assert_eq!(it.item_class.as_deref(), Some("Нательные доспехи"));
    assert_eq!(it.rarity, Rarity::Normal);
    assert_eq!(it.name, "Золочёный доспех");
    let d = it.defence.clone().unwrap();
    assert_eq!((d.armour, d.evasion), (Some(261), Some(237)));
    assert_eq!(it.requirements, req(62, 54, 54, 0));
    assert_eq!(it.rune_sockets, Some(3));
    assert_eq!(it.item_level, Some(80));
}

#[test]
fn russian_mods() {
    let it = item(
        "Класс предмета: Ботинки
Редкость: Редкий
Тропа гибели
Кожаные ботинки
--------
Уровень предмета: 80
--------
{ Префикс \"Сидеритовые\"  (Уровень: 1) — Мана }
+112(105-124) к максимуму маны
{ Префикс \"Моментальные\"  (Уровень: 1) — Скорость }
35% повышение скорости передвижения (desecrated)
{ Суффикс \"холода\"  (Уровень: 2) }
+30(26-30)% к сопротивлению холоду
--------
Осквернено
",
    );
    let mana = find(&it, "+112(105-124) к максимуму маны");
    assert_eq!((mana.kind, mana.affix, mana.name.as_deref(), mana.tier), (Poe2ModKind::Explicit, Some(Poe2Affix::Prefix), Some("Сидеритовые"), Some(1)));
    assert_eq!(find(&it, "35% повышение скорости передвижения").kind, Poe2ModKind::Desecrated);
    assert_eq!(find(&it, "+30(26-30)% к сопротивлению холоду").affix, Some(Poe2Affix::Suffix));
    assert!(it.corrupted);
}

#[test]
fn russian_uncut_gem_and_waystone() {
    let gem = item("Класс предмета: Неогранённые камни умений\nРедкость: Валюта\nНеогранённый камень умения (уровень 19)\n");
    assert_eq!(gem.gem_level, Some(19));
    let waystone = item("Класс предмета: Путевые камни\nРедкость: Обычный\nПутевой камень (Ур. 14)\n--------\nУровень предмета: 80\n");
    assert_eq!(waystone.waystone_tier, Some(14));
    assert_eq!(waystone.name, "Путевой камень (Ур. 14)");
}

#[test]
fn not_an_item() {
    assert!(parse("просто текст").is_err());
    assert!(parse("").is_err());
}
