/**
 * Procedural names. Every call takes the world's Rng, so names are part of the
 * reproducible world state and survive save/load with the RNG state.
 */

const SETTLEMENT_ROOTS = [
  'Ash', 'Bel', 'Cal', 'Dun', 'Eld', 'Fen', 'Gar', 'Haven', 'Ith', 'Jor',
  'Kel', 'Lor', 'Mor', 'Nor', 'Oak', 'Pell', 'Quen', 'Rav', 'Syl', 'Tor',
  'Ulm', 'Val', 'Wes', 'Yar', 'Bri', 'Cald', 'Drem', 'Esk', 'Fallow', 'Glen',
  'Hearth', 'Iron', 'Juniper', 'Kestrel', 'Low', 'Mill', 'Nettle', 'Orchard',
  'Pine', 'Quarry', 'Reed', 'Stone', 'Thorn', 'Vale', 'Willow', 'Amber',
  'Bramble', 'Cinder', 'Dawn', 'Ember', 'Fern', 'Hollow', 'Ivory', 'Jade',
];

const SETTLEMENT_SUFFIXES = [
  'field', 'ford', 'holm', 'mere', 'stead', 'wick', 'vale', 'burn', 'crest',
  'gate', 'hollow', 'march', 'reach', 'ridge', 'shore', 'spring', 'watch',
  'wood', 'fell', 'port', 'bridge', 'haven', 'moor', 'run', 'gard', 'kirk',
];

const KINGDOM_ROOTS = [
  'Ael', 'Aran', 'Bela', 'Cor', 'Dara', 'Eld', 'Fera', 'Gald', 'Hira', 'Ily',
  'Jor', 'Kael', 'Lume', 'Myr', 'Nera', 'Orin', 'Pera', 'Quel', 'Rava', 'Sera',
  'Tala', 'Ura', 'Vela', 'Wren', 'Xan', 'Yara', 'Zora', 'Cindra', 'Dorna',
  'Esk', 'Fjord', 'Grim', 'Halla', 'Isen', 'Kald', 'Lund', 'Mora', 'Nord',
  'Ostra', 'Rune', 'Skal', 'Tind', 'Ulf', 'Vard', 'Ygg', 'Alba', 'Brann',
];

const KINGDOM_SUFFIXES = [
  'ia', 'mark', 'heim', 'gard', 'land', 'oria', 'ath', 'wyn', 'dor', 'vale',
  'reach', 'hold', 'stead', 'mere', 'fell', 'burg', 'lund', 'strand', 'rock',
  'crest', 'moor', 'helm', 'tide', 'fire', 'spire', 'watch', 'haven',
];

const FIRST_FEMALE = [
  'Ada', 'Alma', 'Anya', 'Bera', 'Cara', 'Dara', 'Edda', 'Elsa', 'Fenna',
  'Greta', 'Hana', 'Ilsa', 'Inga', 'Jora', 'Kara', 'Lena', 'Lyra', 'Mara',
  'Mira', 'Nadia', 'Nora', 'Oda', 'Olga', 'Petra', 'Rhea', 'Runa', 'Saga',
  'Sena', 'Siri', 'Talia', 'Thea', 'Tova', 'Una', 'Vera', 'Willa', 'Yara',
  'Ylva', 'Zara', 'Bryn', 'Dagny', 'Eira', 'Freya', 'Gudrun', 'Hilda',
  'Idun', 'Kirsten', 'Liv', 'Maja', 'Nanna', 'Ragnhild', 'Sigrid', 'Solveig',
];

const FIRST_MALE = [
  'Alaric', 'Arne', 'Balin', 'Bran', 'Cael', 'Dain', 'Edric', 'Eirik', 'Ewan',
  'Falk', 'Gareth', 'Gunnar', 'Hadric', 'Halvor', 'Ivar', 'Jarl', 'Kael',
  'Kian', 'Leif', 'Lorcan', 'Magnus', 'Milo', 'Njal', 'Odin', 'Orrin',
  'Rurik', 'Soren', 'Sten', 'Tormod', 'Torin', 'Ulf', 'Vidar', 'Wystan',
  'Yorick', 'Aksel', 'Bard', 'Dag', 'Einar', 'Frode', 'Grim', 'Hakon',
  'Ivar', 'Jorund', 'Ketil', 'Lars', 'Mikkel', 'Nils', 'Rolf', 'Sigurd',
];

const LAST_NAMES = [
  'Ashdown', 'Bearclaw', 'Bellringer', 'Blackwood', 'Briar', 'Copperhand',
  'Dawnhollow', 'Deerfoot', 'Emberly', 'Farrow', 'Fernway', 'Flint', 'Frost',
  'Gale', 'Greywolf', 'Harbor', 'Hearth', 'Hollow', 'Ironwood', 'Kestrel',
  'Larkspur', 'Marsh', 'Millward', 'Moss', 'Nettle', 'Oakenshield', 'Ore',
  'Pike', 'Quill', 'Raven', 'Reed', 'Riverstone', 'Rook', 'Sage', 'Salt',
  'Sparrow', 'Stone', 'Thistle', 'Thorn', 'Tide', 'Vale', 'Willow', 'Wolf',
  'Wren', 'Yarrow', 'Alder', 'Birch', 'Cinder', 'Dune', 'Fen', 'Gorse',
  'Hawthorn', 'Juniper', 'Kelp', 'Linden', 'Mallow', 'Myrtle', 'Otter',
];

const BANNER_PATTERNS = 6;
const BANNER_SYMBOLS = 8;

function cap(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function settlementName(rng) {
  const root = rng.pick(SETTLEMENT_ROOTS);
  const suffix = rng.pick(SETTLEMENT_SUFFIXES);
  return `${root}${suffix}`;
}

export function kingdomName(rng) {
  const root = rng.pick(KINGDOM_ROOTS);
  const suffix = rng.pick(KINGDOM_SUFFIXES);
  return `${root}${suffix}`;
}

export function humanName(rng, sex) {
  const first = rng.pick(sex === 'f' ? FIRST_FEMALE : FIRST_MALE);
  const last = rng.pick(LAST_NAMES);
  return `${first} ${last}`;
}

export function bannerFor(rng) {
  return { pattern: rng.int(0, BANNER_PATTERNS - 1), symbol: rng.int(0, BANNER_SYMBOLS - 1) };
}

/** A compact, readable label for journals and exports. */
export function titleCase(text) {
  return String(text || '')
    .split(/\s+/)
    .map((word) => cap(word))
    .join(' ');
}
