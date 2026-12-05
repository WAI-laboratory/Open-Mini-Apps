/**
 * Unit definitions and conversion. Pure functions only, so the Jest tests in
 * test/mini-apps can import this file directly.
 *
 * Linear units carry `factor`: how many base units one of them is. Units that
 * are not proportional (temperature, fuel consumption) carry toBase/fromBase.
 * Factors are exact definitions where one exists (inch = 0.0254 m,
 * pound = 0.45359237 kg, US gallon = 231 in³, 평 = 400/121 m²).
 */

const linear = (id, symbol, factor, en, ko) => ({ id, symbol, factor, name: { en, ko } });
const custom = (id, symbol, toBase, fromBase, en, ko) => ({ id, symbol, toBase, fromBase, name: { en, ko } });
/** Traditional Korean units: listed only for Korean-language or Korean-region devices. */
const korean = (unit) => ({ ...unit, region: 'KR' });

export const CATEGORIES = [
  {
    id: 'length',
    name: { en: 'Length', ko: '길이' },
    units: [
      linear('mm', 'mm', 0.001, 'Millimeter', '밀리미터'),
      linear('cm', 'cm', 0.01, 'Centimeter', '센티미터'),
      linear('m', 'm', 1, 'Meter', '미터'),
      linear('km', 'km', 1000, 'Kilometer', '킬로미터'),
      linear('in', 'in', 0.0254, 'Inch', '인치'),
      linear('ft', 'ft', 0.3048, 'Foot', '피트'),
      linear('yd', 'yd', 0.9144, 'Yard', '야드'),
      linear('mi', 'mi', 1609.344, 'Mile', '마일'),
      linear('nmi', 'nmi', 1852, 'Nautical mile', '해리'),
    ],
    defaults: ['cm', 'in'],
    defaultsBy: { us: ['in', 'cm'] },
  },
  {
    id: 'area',
    name: { en: 'Area', ko: '넓이' },
    units: [
      linear('cm2', 'cm²', 1e-4, 'Square centimeter', '제곱센티미터'),
      linear('m2', 'm²', 1, 'Square meter', '제곱미터'),
      korean(linear('pyeong', '평', 400 / 121, 'Pyeong (Korean)', '평')),
      linear('ha', 'ha', 1e4, 'Hectare', '헥타르'),
      linear('km2', 'km²', 1e6, 'Square kilometer', '제곱킬로미터'),
      linear('in2', 'in²', 0.00064516, 'Square inch', '제곱인치'),
      linear('ft2', 'ft²', 0.09290304, 'Square foot', '제곱피트'),
      linear('yd2', 'yd²', 0.83612736, 'Square yard', '제곱야드'),
      linear('acre', 'ac', 4046.8564224, 'Acre', '에이커'),
      linear('mi2', 'mi²', 2589988.110336, 'Square mile', '제곱마일'),
    ],
    defaults: ['m2', 'ft2'],
    defaultsBy: { us: ['ft2', 'm2'], kr: ['m2', 'pyeong'] },
  },
  {
    id: 'volume',
    name: { en: 'Volume', ko: '부피' },
    units: [
      linear('ml', 'mL', 0.001, 'Milliliter', '밀리리터'),
      linear('l', 'L', 1, 'Liter', '리터'),
      linear('m3', 'm³', 1000, 'Cubic meter', '세제곱미터'),
      linear('tsp', 'tsp', 0.00492892159375, 'Teaspoon (US)', '티스푼 (미국)'),
      linear('tbsp', 'tbsp', 0.01478676478125, 'Tablespoon (US)', '테이블스푼 (미국)'),
      linear('floz', 'fl oz', 0.0295735295625, 'Fluid ounce (US)', '액량 온스 (미국)'),
      linear('cup', 'cup', 0.2365882365, 'Cup (US)', '컵 (미국)'),
      linear('pt', 'pt', 0.473176473, 'Pint (US)', '파인트 (미국)'),
      linear('qt', 'qt', 0.946352946, 'Quart (US)', '쿼트 (미국)'),
      linear('gal', 'gal', 3.785411784, 'Gallon (US)', '갤런 (미국)'),
      linear('galuk', 'gal (UK)', 4.54609, 'Gallon (UK)', '갤런 (영국)'),
      linear('in3', 'in³', 0.016387064, 'Cubic inch', '세제곱인치'),
      linear('ft3', 'ft³', 28.316846592, 'Cubic foot', '세제곱피트'),
    ],
    defaults: ['l', 'gal'],
    defaultsBy: { us: ['gal', 'l'] },
  },
  {
    id: 'mass',
    name: { en: 'Weight', ko: '무게' },
    units: [
      linear('mg', 'mg', 1e-6, 'Milligram', '밀리그램'),
      linear('g', 'g', 0.001, 'Gram', '그램'),
      linear('kg', 'kg', 1, 'Kilogram', '킬로그램'),
      linear('t', 't', 1000, 'Metric ton', '톤'),
      linear('oz', 'oz', 0.028349523125, 'Ounce', '온스'),
      linear('lb', 'lb', 0.45359237, 'Pound', '파운드'),
      linear('st', 'st', 6.35029318, 'Stone', '스톤'),
      korean(linear('don', '돈', 0.00375, 'Don (Korean, 3.75 g)', '돈')),
      korean(linear('geun', '근', 0.6, 'Geun (Korean, 600 g)', '근')),
    ],
    defaults: ['kg', 'lb'],
    defaultsBy: { us: ['lb', 'kg'] },
  },
  {
    id: 'temperature',
    name: { en: 'Temperature', ko: '온도' },
    units: [
      custom('c', '°C', (v) => v, (v) => v, 'Celsius', '섭씨'),
      custom('f', '°F', (v) => ((v - 32) * 5) / 9, (v) => (v * 9) / 5 + 32, 'Fahrenheit', '화씨'),
      custom('k', 'K', (v) => v - 273.15, (v) => v + 273.15, 'Kelvin', '켈빈'),
    ],
    defaults: ['c', 'f'],
    defaultsBy: { fahrenheit: ['f', 'c'] },
  },
  {
    id: 'speed',
    name: { en: 'Speed', ko: '속도' },
    units: [
      linear('mps', 'm/s', 1, 'Meters per second', '초속 미터'),
      linear('kmh', 'km/h', 1 / 3.6, 'Kilometers per hour', '시속 킬로미터'),
      linear('mph', 'mph', 0.44704, 'Miles per hour', '시속 마일'),
      linear('kn', 'kn', 1852 / 3600, 'Knot', '노트'),
      linear('fps', 'ft/s', 0.3048, 'Feet per second', '초속 피트'),
    ],
    defaults: ['kmh', 'mph'],
    defaultsBy: { us: ['mph', 'kmh'] },
  },
  {
    id: 'time',
    name: { en: 'Time', ko: '시간' },
    units: [
      linear('ms', 'ms', 0.001, 'Millisecond', '밀리초'),
      linear('s', 's', 1, 'Second', '초'),
      linear('min', 'min', 60, 'Minute', '분'),
      linear('h', 'h', 3600, 'Hour', '시간'),
      linear('d', 'd', 86400, 'Day', '일'),
      linear('wk', 'wk', 604800, 'Week', '주'),
      linear('mo', 'mo', 2629746, 'Month (average)', '개월 (평균)'),
      linear('yr', 'yr', 31556952, 'Year (average)', '년 (평균)'),
    ],
    defaults: ['h', 'min'],
  },
  {
    id: 'data',
    name: { en: 'Data', ko: '데이터' },
    units: [
      linear('bit', 'bit', 0.125, 'Bit', '비트'),
      linear('b', 'B', 1, 'Byte', '바이트'),
      linear('kb', 'kB', 1e3, 'Kilobyte', '킬로바이트'),
      linear('mb', 'MB', 1e6, 'Megabyte', '메가바이트'),
      linear('gb', 'GB', 1e9, 'Gigabyte', '기가바이트'),
      linear('tb', 'TB', 1e12, 'Terabyte', '테라바이트'),
      linear('kib', 'KiB', 1024, 'Kibibyte', '키비바이트'),
      linear('mib', 'MiB', 1024 ** 2, 'Mebibyte', '메비바이트'),
      linear('gib', 'GiB', 1024 ** 3, 'Gibibyte', '기비바이트'),
      linear('tib', 'TiB', 1024 ** 4, 'Tebibyte', '테비바이트'),
    ],
    defaults: ['gb', 'gib'],
  },
  {
    id: 'pressure',
    name: { en: 'Pressure', ko: '압력' },
    units: [
      linear('pa', 'Pa', 1, 'Pascal', '파스칼'),
      linear('kpa', 'kPa', 1e3, 'Kilopascal', '킬로파스칼'),
      linear('mpa', 'MPa', 1e6, 'Megapascal', '메가파스칼'),
      linear('bar', 'bar', 1e5, 'Bar', '바'),
      linear('atm', 'atm', 101325, 'Atmosphere', '기압'),
      linear('psi', 'psi', 6894.757293168361, 'Pound per square inch', '제곱인치당 파운드'),
      linear('mmhg', 'mmHg', 133.322387415, 'Millimeter of mercury', '수은주 밀리미터'),
    ],
    defaults: ['psi', 'kpa'],
  },
  {
    id: 'energy',
    name: { en: 'Energy', ko: '에너지' },
    units: [
      linear('j', 'J', 1, 'Joule', '줄'),
      linear('kj', 'kJ', 1e3, 'Kilojoule', '킬로줄'),
      linear('cal', 'cal', 4.184, 'Calorie', '칼로리'),
      linear('kcal', 'kcal', 4184, 'Kilocalorie', '킬로칼로리'),
      linear('wh', 'Wh', 3600, 'Watt-hour', '와트시'),
      linear('kwh', 'kWh', 3.6e6, 'Kilowatt-hour', '킬로와트시'),
      linear('btu', 'BTU', 1055.05585262, 'British thermal unit', '영국 열량 단위'),
    ],
    defaults: ['kcal', 'kj'],
  },
  {
    id: 'power',
    name: { en: 'Power', ko: '일률' },
    units: [
      linear('w', 'W', 1, 'Watt', '와트'),
      linear('kw', 'kW', 1e3, 'Kilowatt', '킬로와트'),
      linear('hp', 'hp', 745.6998715822702, 'Horsepower (mechanical)', '마력 (영국)'),
      linear('ps', 'PS', 735.49875, 'Horsepower (metric)', '마력 (미터법)'),
    ],
    defaults: ['kw', 'hp'],
    defaultsBy: { us: ['hp', 'kw'], kr: ['kw', 'ps'] },
  },
  {
    id: 'fuel',
    name: { en: 'Fuel economy', ko: '연비' },
    units: [
      linear('kml', 'km/L', 1, 'Kilometers per liter', '리터당 킬로미터'),
      custom('l100', 'L/100 km', (v) => 100 / v, (v) => 100 / v, 'Liters per 100 km', '100km당 리터'),
      linear('mpg', 'mpg (US)', 1.609344 / 3.785411784, 'Miles per gallon (US)', '갤런당 마일 (미국)'),
      linear('mpguk', 'mpg (UK)', 1.609344 / 4.54609, 'Miles per gallon (UK)', '갤런당 마일 (영국)'),
    ],
    defaults: ['l100', 'mpg'],
    defaultsBy: { us: ['mpg', 'l100'], kr: ['kml', 'mpg'] },
  },
  {
    id: 'angle',
    name: { en: 'Angle', ko: '각도' },
    units: [
      linear('deg', '°', 1, 'Degree', '도'),
      linear('rad', 'rad', 180 / Math.PI, 'Radian', '라디안'),
      linear('grad', 'gon', 0.9, 'Gradian', '그레이드'),
      linear('turn', 'turn', 360, 'Turn', '회전'),
      linear('arcmin', '′', 1 / 60, 'Arcminute', '분'),
      linear('arcsec', '″', 1 / 3600, 'Arcsecond', '초'),
    ],
    defaults: ['deg', 'rad'],
  },
];

export const CURRENCY = { id: 'currency', name: { en: 'Currency', ko: '환율' } };

/**
 * The units a device sees. Korean units (평, 돈, 근) only appear when the app
 * runs in Korean or on a device set to the Korean region.
 */
export function visibleUnits(c, showKorean) {
  return showKorean ? c.units : c.units.filter((u) => u.region !== 'KR');
}

/**
 * The pair a category opens with. Korean devices get Korean-style pairs where
 * they differ (m² → 평, km/L, PS); US-measurement devices start from US units
 * (ft², lb, mpg, hp); Fahrenheit devices start from °F; everyone else gets
 * `defaults`.
 */
export function defaultPair(c, { korean = false, measurementSystem = 'metric', temperatureUnit = 'celsius' } = {}) {
  const by = c.defaultsBy || {};
  if (korean && by.kr) return by.kr;
  if (temperatureUnit === 'fahrenheit' && by.fahrenheit) return by.fahrenheit;
  if (measurementSystem === 'us' && by.us) return by.us;
  return c.defaults;
}

export function category(id) {
  return CATEGORIES.find((c) => c.id === id);
}

export function unitIn(categoryOrId, unitId) {
  const c = typeof categoryOrId === 'string' ? category(categoryOrId) : categoryOrId;
  return c && c.units.find((u) => u.id === unitId);
}

/** Converts `value` from one unit to another. Returns NaN when undefined (e.g. 0 L/100 km). */
export function convert(value, from, to) {
  if (!Number.isFinite(value) || !from || !to) return NaN;
  const base = from.toBase ? from.toBase(value) : value * from.factor;
  const result = to.fromBase ? to.fromBase(base) : base / to.factor;
  return Number.isFinite(result) ? result : NaN;
}

/**
 * Exchange rates are quoted per one base currency (EUR for the ECB feed).
 * Returns NaN when either currency is missing.
 */
export function convertCurrency(value, from, to, rates) {
  const a = from === rates.base ? 1 : rates.rates[from];
  const b = to === rates.base ? 1 : rates.rates[to];
  if (!Number.isFinite(value) || !a || !b) return NaN;
  return (value / a) * b;
}

/**
 * Parses what people type: "1,234.5", "1 234,5" in locales with a decimal
 * comma, "-3", "1e3". Returns NaN for anything else.
 */
export function parseNumber(text, decimalSeparator = '.') {
  if (typeof text !== 'string') return NaN;
  let clean = text.trim().replace(/[\s']/g, '');
  if (!clean) return NaN;
  if (decimalSeparator === ',') clean = clean.replace(/\./g, '').replace(',', '.');
  else clean = clean.replace(/,/g, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(clean)) return NaN;
  return Number(clean);
}

/** Up to 10 significant digits, scientific notation for very large or small values. */
export function formatNumber(value, locale = 'en') {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1e15 || abs < 1e-6) {
    const [mantissa, exponent] = value.toExponential(6).split('e');
    return `${Number(mantissa).toLocaleString(locale, { maximumFractionDigits: 6 })}×10${superscript(Number(exponent))}`;
  }
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: 10 }).format(Number(value.toPrecision(10)));
}

const SUPERSCRIPTS = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
function superscript(n) {
  return String(n)
    .split('')
    .map((c) => SUPERSCRIPTS[c] || c)
    .join('');
}

/** The plain number for copying: no grouping, so it pastes cleanly anywhere. */
export function plainNumber(value) {
  if (!Number.isFinite(value)) return '';
  return String(Number(value.toPrecision(12)));
}
