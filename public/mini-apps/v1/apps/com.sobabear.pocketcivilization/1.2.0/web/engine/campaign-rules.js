/**
 * Campaign rules data: nations, difficulty, wonders and inspirations.
 * No imports, so every engine module can read it without creating a cycle.
 * Bonuses are additive shares (0.1 = +10%) unless the key says otherwise:
 * `moves` is tiles, `stability` and `relation` are points.
 */

export const NATIONS = Object.freeze({
  korea: {
    name: { en: 'Korea', ko: '한국' }, color: '#3f7fcf', banner: { pattern: 0, symbol: 0 }, bonus: { science: 0.1 },
    cities: {
      en: ['Seoul', 'Gyeongju', 'Gaeseong', 'Pyongyang', 'Buyeo', 'Jeonju', 'Suwon', 'Gangneung', 'Jinju', 'Andong', 'Jeju', 'Chungju'],
      ko: ['서울', '경주', '개성', '평양', '부여', '전주', '수원', '강릉', '진주', '안동', '제주', '충주'],
    },
  },
  egypt: {
    name: { en: 'Egypt', ko: '이집트' }, color: '#d6a33e', banner: { pattern: 3, symbol: 1 }, bonus: { wonder: 0.35 },
    cities: {
      en: ['Memphis', 'Thebes', 'Alexandria', 'Giza', 'Heliopolis', 'Abydos', 'Aswan', 'Sais', 'Bubastis', 'Edfu', 'Tanis', 'Kom Ombo'],
      ko: ['멤피스', '테베', '알렉산드리아', '기자', '헬리오폴리스', '아비도스', '아스완', '사이스', '부바스티스', '에드푸', '타니스', '콤옴보'],
    },
  },
  rome: {
    name: { en: 'Rome', ko: '로마' }, color: '#a8324a', banner: { pattern: 1, symbol: 3 }, bonus: { settlers: 0.5 },
    cities: {
      en: ['Rome', 'Ostia', 'Antium', 'Capua', 'Ravenna', 'Mediolanum', 'Aquileia', 'Pompeii', 'Verona', 'Ariminum', 'Cumae', 'Brundisium'],
      ko: ['로마', '오스티아', '안티움', '카푸아', '라벤나', '메디올라눔', '아퀼레이아', '폼페이', '베로나', '아리미눔', '쿠마이', '브룬디시움'],
    },
  },
  mongolia: {
    name: { en: 'Mongolia', ko: '몽골' }, color: '#4f9aa8', banner: { pattern: 5, symbol: 2 }, bonus: { moves: 2 },
    cities: {
      en: ['Karakorum', 'Avarga', 'Shangdu', 'Khovd', 'Orkhon', 'Selenge', 'Khentii', 'Tamir', 'Ongi', 'Altai', 'Uliastai', 'Bayankhongor'],
      ko: ['카라코룸', '아바르가', '상도', '호브드', '오르혼', '셀렝게', '헨티', '타미르', '옹기', '알타이', '울리아스타이', '바얀홍고르'],
    },
  },
  mali: {
    name: { en: 'Mali', ko: '말리' }, color: '#3f9d6c', banner: { pattern: 2, symbol: 5 }, bonus: { gold: 0.3 },
    cities: {
      en: ['Niani', 'Timbuktu', 'Djenne', 'Gao', 'Walata', 'Segou', 'Mopti', 'Kangaba', 'Dia', 'Taghaza', 'Kayes', 'Sikasso'],
      ko: ['니아니', '팀북투', '젠네', '가오', '왈라타', '세구', '몹티', '캉가바', '디아', '타가자', '카예스', '시카소'],
    },
  },
  inca: {
    name: { en: 'Inca', ko: '잉카' }, color: '#d9702f', banner: { pattern: 4, symbol: 4 }, bonus: { food: 0.2 },
    cities: {
      en: ['Cusco', 'Machu Picchu', 'Ollantaytambo', 'Pisac', 'Quito', 'Cajamarca', 'Vilcabamba', 'Huanuco', 'Tumbes', 'Raqchi', 'Choquequirao', 'Vilcashuaman'],
      ko: ['쿠스코', '마추픽추', '오얀타이탐보', '피삭', '키토', '카하마르카', '빌카밤바', '우아누코', '툼베스', '락치', '초케키라오', '빌카스우아만'],
    },
  },
  greece: {
    name: { en: 'Greece', ko: '그리스' }, color: '#8a63c2', banner: { pattern: 2, symbol: 7 }, bonus: { relation: 20, gift: 0.5 },
    cities: {
      en: ['Athens', 'Sparta', 'Corinth', 'Argos', 'Delphi', 'Olympia', 'Rhodes', 'Miletus', 'Ephesus', 'Knossos', 'Mycenae', 'Megara'],
      ko: ['아테네', '스파르타', '코린토스', '아르고스', '델포이', '올림피아', '로도스', '밀레토스', '에페소스', '크노소스', '미케네', '메가라'],
    },
  },
  vikings: {
    name: { en: 'Scandinavia', ko: '바이킹' }, color: '#5f7186', banner: { pattern: 1, symbol: 6 }, bonus: { strength: 0.25 },
    cities: {
      en: ['Uppsala', 'Birka', 'Hedeby', 'Roskilde', 'Kaupang', 'Nidaros', 'Bergen', 'Ribe', 'Jelling', 'Lund', 'Visby', 'Reykjavik'],
      ko: ['웁살라', '비르카', '헤데비', '로스킬레', '카우팡', '니다로스', '베르겐', '리베', '옐링', '룬드', '비스뷔', '레이캬비크'],
    },
  },
});
export const NATION_KEYS = Object.freeze(Object.keys(NATIONS));

/** What rivals gain or lose; the player is never changed by difficulty. */
export const DIFFICULTIES = Object.freeze({
  easy: { science: -0.2, wonder: -0.4, strength: -0.15 },
  normal: { science: 0.1 },
  hard: { science: 0.6, wonder: 0.4, strength: 0.25 },
});

/** One of each in the world. Costs, work and tech needs are in BUILDING_INFO. */
export const WONDERS = Object.freeze({
  pyramids: { work: 0.15 },
  gardens: { food: 0.15 },
  lighthouse: { gold: 0.3 },
  library: { science: 0.12 },
  colosseum: { stability: 10 },
  greatWall: { defense: 0.4 },
});
export const WONDER_TYPES = Object.freeze(Object.keys(WONDERS));

/**
 * Inspirations: reach a goal in play and the next level of that technology
 * costs less. Each entry is [metric, amount], in order.
 */
export const INSPIRATION_DISCOUNT = 0.4;
export const INSPIRATIONS = Object.freeze({
  agriculture: [['farms', 3], ['farms', 8]],
  construction: [['buildings', 10], ['buildings', 25]],
  mining: [['mines', 1], ['mines', 3]],
  transport: [['cities', 2], ['cities', 4]],
  trade: [['met', 1], ['markets', 2]],
  medicine: [['population', 25], ['population', 60]],
  military: [['warriors', 2], ['barracks', 1]],
  governance: [['cities', 3], ['wonders', 1]],
});

/**
 * True when the campaign was started with a chosen nation. Campaigns saved by
 * 1.1.0 have none and keep playing by their old rules, without wonders or
 * inspirations.
 */
export function hasNationRules(world) {
  const campaign = world?.mode === 'lead' ? world.campaign : null;
  return Boolean(campaign && NATIONS[campaign.nations?.[campaign.kingdomId]]);
}

/** Sum of a nation's trait, the wonders it holds and difficulty. Always 0 outside a campaign. */
export function bonus(world, kingdomId, key) {
  const campaign = world?.mode === 'lead' ? world.campaign : null;
  if (!campaign || !kingdomId) return 0;
  let total = NATIONS[campaign.nations?.[kingdomId]]?.bonus[key] || 0;
  for (const [type, settlementId] of Object.entries(campaign.wonders || {})) {
    const share = WONDERS[type]?.[key];
    if (!share) continue;
    const city = world.maps?.settlements?.get(settlementId);
    if (city?.alive && city.kingdomId === kingdomId) total += share;
  }
  if (kingdomId !== campaign.kingdomId) total += DIFFICULTIES[campaign.difficulty]?.[key] || 0;
  return total;
}

/** A nation nobody has played yet, for a city that breaks away. Null outside nation rules. */
export function spareNation(world) {
  if (!hasNationRules(world)) return null;
  const used = new Set(Object.values(world.campaign.nations));
  const free = NATION_KEYS.filter((key) => !used.has(key));
  return free[world.tick % free.length] || null;
}

/** First unused historical city name for a kingdom, or null to fall back to a generated one. */
export function nationCityName(world, kingdomId) {
  const campaign = world?.campaign;
  const nation = NATIONS[campaign?.nations?.[kingdomId]];
  if (!nation) return null;
  const used = new Set((world.settlements || []).map((settlement) => settlement.name));
  return nation.cities[campaign.locale === 'ko' ? 'ko' : 'en'].find((name) => !used.has(name)) || null;
}
