/**
 * Jobs, skills and items: the numbers only. Names and descriptions live in
 * strings.js under `name.<id>` and `tip.<id>`.
 *
 * Adapted from Progress Knight by ihtasham42
 * (https://github.com/ihtasham42/progress-knight), released into the public
 * domain under the Unlicense. Ids are the original ones so balance stays the same.
 */

export const levels = (...pairs) => ({ type: 'task', levels: pairs });
export const age = (value, firstLifeValue) => ({ type: 'age', value, firstLifeValue });
export const coins = (value) => ({ type: 'coins', value });
export const evil = (value) => ({ type: 'evil', value });
export const linear = (perLevel) => ({ type: 'linear', perLevel });
export const logarithmic = (base, divisor = 1, minimum = 0) => ({ type: 'logarithmic', base, divisor, minimum });

export const jobGroups = {
  'Common work': { color: '#55a630' },
  Military: { color: '#e63946' },
  'The Arcane Association': { color: '#c71585', unlock: { requirement: levels(['Concentration', 200], ['Meditation', 200]) } },
};

export const skillGroups = {
  Fundamentals: { color: '#4a4e69' },
  Combat: { color: '#ff704d' },
  Magic: { color: '#875f9a' },
  'Dark magic': { color: '#73000f', unlock: { requirement: evil(1) } },
};

export const itemGroups = {
  Properties: { color: '#219ebc' },
  Misc: { color: '#b56576' },
};

export const jobs = {
  Beggar: { icon: '🪙', category: 'Common work', maxXp: 50, income: 5 },
  Farmer: { icon: '🌾', category: 'Common work', maxXp: 100, income: 9, unlock: { requirement: levels(['Beggar', 10]) } },
  Fisherman: { icon: '🐟', category: 'Common work', maxXp: 200, income: 15, unlock: { requirement: levels(['Farmer', 10]) } },
  Miner: { icon: '⛏️', category: 'Common work', maxXp: 400, income: 40, unlock: { requirement: levels(['Strength', 10], ['Fisherman', 10]) } },
  Blacksmith: { icon: '⚒️', category: 'Common work', maxXp: 800, income: 80, unlock: { requirement: levels(['Strength', 30], ['Miner', 10]) } },
  Merchant: { icon: '🏪', category: 'Common work', maxXp: 1600, income: 150, unlock: { requirement: levels(['Bargaining', 50], ['Blacksmith', 10]) } },
  Squire: { icon: '🛡️', category: 'Military', maxXp: 100, income: 5, unlock: { requirement: levels(['Strength', 5]) } },
  Footman: { icon: '🗡️', category: 'Military', maxXp: 1000, income: 50, unlock: { requirement: levels(['Strength', 20], ['Squire', 10]) } },
  'Veteran footman': { icon: '⚔️', category: 'Military', maxXp: 10000, income: 120, unlock: { requirement: levels(['Battle tactics', 40], ['Footman', 10]) } },
  Knight: { icon: '🐴', category: 'Military', maxXp: 100000, income: 300, unlock: { requirement: levels(['Strength', 100], ['Veteran footman', 10]) } },
  'Veteran knight': { icon: '🎖️', category: 'Military', maxXp: 1000000, income: 1000, unlock: { requirement: levels(['Battle tactics', 150], ['Knight', 10]) } },
  'Elite knight': { icon: '🏅', category: 'Military', maxXp: 7500000, income: 3000, unlock: { requirement: levels(['Strength', 300], ['Veteran knight', 10]) } },
  'Holy knight': { icon: '☀️', category: 'Military', maxXp: 40000000, income: 15000, unlock: { requirement: levels(['Mana control', 500], ['Elite knight', 10]) } },
  'Legendary knight': {
    icon: '👑',
    category: 'Military',
    maxXp: 150000000,
    income: 50000,
    unlock: { requirement: levels(['Mana control', 1000], ['Battle tactics', 1000], ['Holy knight', 10]) },
  },
  Student: { icon: '📖', category: 'The Arcane Association', maxXp: 100000, income: 100, unlock: { requirement: levels(['Concentration', 200], ['Meditation', 200]) } },
  'Apprentice mage': { icon: '⚗️', category: 'The Arcane Association', maxXp: 1000000, income: 1000, unlock: { requirement: levels(['Mana control', 400], ['Student', 10]) } },
  Mage: { icon: '🪄', category: 'The Arcane Association', maxXp: 10000000, income: 7500, unlock: { requirement: levels(['Mana control', 700], ['Apprentice mage', 10]) } },
  Wizard: { icon: '✨', category: 'The Arcane Association', maxXp: 100000000, income: 50000, unlock: { requirement: levels(['Mana control', 1000], ['Mage', 10]) } },
  'Master wizard': { icon: '🔮', category: 'The Arcane Association', maxXp: 10000000000, income: 250000, unlock: { requirement: levels(['Mana control', 1500], ['Wizard', 10]) } },
  Chairman: { icon: '🏛️', category: 'The Arcane Association', maxXp: 1000000000000, income: 1000000, unlock: { requirement: levels(['Mana control', 2000], ['Master wizard', 10]) } },
};

export const skills = {
  Concentration: { icon: '🎯', category: 'Fundamentals', maxXp: 100, effect: linear(0.01), stat: 'skillXp', modifiers: [{ stat: 'xp', target: { kind: 'skill' }, order: 30 }] },
  Productivity: {
    icon: '📈',
    category: 'Fundamentals',
    maxXp: 100,
    effect: linear(0.01),
    stat: 'jobXp',
    unlock: { requirement: levels(['Concentration', 5]) },
    modifiers: [{ stat: 'xp', target: { kind: 'job' }, order: 30 }],
  },
  Bargaining: {
    icon: '🤝',
    category: 'Fundamentals',
    maxXp: 100,
    effect: logarithmic(7, -10, 0.1),
    stat: 'expenses',
    unlock: { requirement: levels(['Concentration', 20]) },
    modifiers: [{ stat: 'expense', order: 10 }],
  },
  Meditation: {
    icon: '🌸',
    category: 'Fundamentals',
    maxXp: 100,
    effect: linear(0.01),
    stat: 'happiness',
    unlock: { requirement: levels(['Concentration', 30], ['Productivity', 20]) },
    modifiers: [{ stat: 'happiness', order: 10 }],
  },
  Strength: { icon: '💪', category: 'Combat', maxXp: 100, effect: linear(0.01), stat: 'militaryPay', modifiers: [{ stat: 'income', target: { category: 'Military' }, order: 20 }] },
  'Battle tactics': {
    icon: '🗺️',
    category: 'Combat',
    maxXp: 100,
    effect: linear(0.01),
    stat: 'militaryXp',
    unlock: { requirement: levels(['Concentration', 20]) },
    modifiers: [{ stat: 'xp', target: { category: 'Military' }, order: 70 }],
  },
  'Muscle memory': {
    icon: '🧠',
    category: 'Combat',
    maxXp: 100,
    effect: linear(0.01),
    stat: 'strengthXp',
    unlock: { requirement: levels(['Concentration', 30], ['Strength', 30]) },
    modifiers: [{ stat: 'xp', target: { task: 'Strength' }, order: 70 }],
  },
  'Mana control': {
    icon: '💧',
    category: 'Magic',
    maxXp: 100,
    effect: linear(0.01),
    stat: 'arcaneXp',
    unlock: { requirement: levels(['Concentration', 200], ['Meditation', 200]) },
    modifiers: [{ stat: 'xp', target: { category: 'The Arcane Association' }, order: 70 }],
  },
  Immortality: {
    icon: '♾️',
    category: 'Magic',
    maxXp: 100,
    effect: logarithmic(33),
    stat: 'lifespan',
    unlock: { requirement: levels(['Apprentice mage', 10]) },
    modifiers: [{ stat: 'lifespan', order: 10 }],
  },
  'Time warping': {
    icon: '⏳',
    category: 'Magic',
    maxXp: 100,
    effect: logarithmic(13),
    stat: 'gameSpeed',
    unlock: { requirement: levels(['Mage', 10]) },
    modifiers: [{ stat: 'timeWarp' }],
  },
  'Super immortality': {
    icon: '💗',
    category: 'Magic',
    maxXp: 100,
    effect: linear(0.01),
    stat: 'lifespan',
    unlock: { requirement: levels(['Chairman', 1000]) },
    modifiers: [{ stat: 'lifespan', order: 20 }],
  },
  'Dark influence': { icon: '👁️', category: 'Dark magic', maxXp: 100, effect: linear(0.01), stat: 'allXp', unlock: { requirement: evil(1) }, modifiers: [{ stat: 'xp', order: 10 }] },
  'Evil control': { icon: '🔒', category: 'Dark magic', maxXp: 100, effect: linear(0.01), stat: 'shadowGain', unlock: { requirement: evil(1) }, modifiers: [{ stat: 'evilGain', order: 10 }] },
  Intimidation: { icon: '🌫️', category: 'Dark magic', maxXp: 100, effect: logarithmic(7, -10, 0.1), stat: 'expenses', unlock: { requirement: evil(1) }, modifiers: [{ stat: 'expense', order: 20 }] },
  'Demon training': { icon: '🔥', category: 'Dark magic', maxXp: 100, effect: linear(0.01), stat: 'allXp', unlock: { requirement: evil(25) }, modifiers: [{ stat: 'xp', order: 20 }] },
  'Blood meditation': { icon: '🌙', category: 'Dark magic', maxXp: 100, effect: linear(0.01), stat: 'shadowGain', unlock: { requirement: evil(75) }, modifiers: [{ stat: 'evilGain', order: 20 }] },
  "Demon's wealth": { icon: '💎', category: 'Dark magic', maxXp: 100, effect: linear(0.002), stat: 'jobPay', unlock: { requirement: evil(500) }, modifiers: [{ stat: 'income', order: 10 }] },
};

const happinessHome = [{ stat: 'happiness', order: 30 }];

export const items = {
  Homeless: { icon: '🌧️', category: 'Properties', slot: 'property', expense: 0, effect: 1, stat: 'happiness', modifiers: happinessHome },
  Tent: { icon: '⛺', category: 'Properties', slot: 'property', expense: 15, effect: 1.4, stat: 'happiness', modifiers: happinessHome },
  'Wooden hut': { icon: '🛖', category: 'Properties', slot: 'property', expense: 100, effect: 2, stat: 'happiness', savingsDays: 100, modifiers: happinessHome },
  Cottage: { icon: '🏡', category: 'Properties', slot: 'property', expense: 750, effect: 3.5, stat: 'happiness', savingsDays: 100, modifiers: happinessHome },
  House: { icon: '🏠', category: 'Properties', slot: 'property', expense: 3000, effect: 6, stat: 'happiness', savingsDays: 100, modifiers: happinessHome },
  'Large house': { icon: '🏘️', category: 'Properties', slot: 'property', expense: 25000, effect: 12, stat: 'happiness', savingsDays: 100, modifiers: happinessHome },
  'Small palace': { icon: '🏰', category: 'Properties', slot: 'property', expense: 300000, effect: 25, stat: 'happiness', savingsDays: 100, modifiers: happinessHome },
  'Grand palace': { icon: '🏯', category: 'Properties', slot: 'property', expense: 5000000, effect: 60, stat: 'happiness', savingsDays: 100, modifiers: happinessHome },
  Book: { icon: '📕', category: 'Misc', slot: 'equipment', expense: 10, effect: 1.5, stat: 'skillXp', modifiers: [{ stat: 'xp', target: { kind: 'skill' }, order: 40 }] },
  Dumbbells: { icon: '🏋️', category: 'Misc', slot: 'equipment', expense: 50, effect: 1.5, stat: 'strengthXp', savingsDays: 100, modifiers: [{ stat: 'xp', target: { task: 'Strength' }, order: 80 }] },
  'Personal squire': { icon: '🧑‍🌾', category: 'Misc', slot: 'equipment', expense: 200, effect: 2, stat: 'jobXp', savingsDays: 100, modifiers: [{ stat: 'xp', target: { kind: 'job' }, order: 40 }] },
  'Steel longsword': { icon: '🗡️', category: 'Misc', slot: 'equipment', expense: 1000, effect: 2, stat: 'militaryXp', savingsDays: 100, modifiers: [{ stat: 'xp', target: { category: 'Military' }, order: 80 }] },
  Butler: { icon: '🤵', category: 'Misc', slot: 'equipment', expense: 7500, effect: 1.5, stat: 'happiness', savingsDays: 100, modifiers: [{ stat: 'happiness', order: 20 }] },
  'Sapphire charm': { icon: '💠', category: 'Misc', slot: 'equipment', expense: 50000, effect: 3, stat: 'magicXp', savingsDays: 100, modifiers: [{ stat: 'xp', target: { category: 'Magic' }, order: 70 }] },
  'Study desk': { icon: '🪑', category: 'Misc', slot: 'equipment', expense: 1000000, effect: 2, stat: 'skillXp', savingsDays: 100, modifiers: [{ stat: 'xp', target: { kind: 'skill' }, order: 50 }] },
  Library: { icon: '📚', category: 'Misc', slot: 'equipment', expense: 10000000, effect: 1.5, stat: 'skillXp', savingsDays: 100, modifiers: [{ stat: 'xp', target: { kind: 'skill' }, order: 60 }] },
};

export const eyeRebirthRequirement = age(65, 55);

export const featureUnlocks = {
  Shop: { requirement: coins(items.Tent.expense * 50), permanent: true },
  'Rebirth tab': { requirement: age(25) },
  'Rebirth note 1': { requirement: age(45) },
  'Rebirth note 2': { requirement: eyeRebirthRequirement },
  'Rebirth note 3': { requirement: age(200) },
  'Evil info': { requirement: evil(1) },
  'Time warping info': { requirement: levels(['Mage', 10]) },
  Automation: { requirement: age(20), permanent: true },
  'Quick task display': { requirement: age(20), permanent: true },
};
