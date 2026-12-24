import {
  hasBatchim,
  koreanJosa,
  resolveKoreanParticles,
} from '../../apps/pocket-civilization/src/campaign-text.js';
import { STRINGS } from '../../apps/pocket-civilization/src/strings.js';

describe('campaign-text Korean particles', () => {
  test('picks subject/object particles from the final consonant', () => {
    expect(hasBatchim('창고')).toBe(false);
    expect(hasBatchim('농장')).toBe(true);
    expect(hasBatchim('집')).toBe(true);
    expect(hasBatchim('항구')).toBe(false);
    expect(koreanJosa('창고', 'subject')).toBe('가');
    expect(koreanJosa('농장', 'subject')).toBe('이');
    expect(koreanJosa('집', 'subject')).toBe('이');
    expect(koreanJosa('항구', 'subject')).toBe('가');
    expect(koreanJosa('창고', 'object')).toBe('를');
    expect(koreanJosa('농장', 'object')).toBe('을');
    expect(koreanJosa('시장', 'object')).toBe('을');
    expect(koreanJosa('항구', 'object')).toBe('를');
    expect(koreanJosa('산', 'direction')).toBe('으로');
    expect(koreanJosa('서울', 'direction')).toBe('로');
    expect(koreanJosa('집', 'direction')).toBe('으로');
    expect(koreanJosa('나', 'direction')).toBe('로');
  });

  test('resolves particles in campaign sentences and is idempotent', () => {
    const built = resolveKoreanParticles('Juniperhollow에 창고이(가) 완성되었습니다.');
    expect(built).toBe('Juniperhollow에 창고가 완성되었습니다.');
    expect(built).not.toContain('이(가)');
    expect(resolveKoreanParticles(built)).toBe(built);
    expect(resolveKoreanParticles('집이(가) 시장을(를) 짓습니다.'))
      .toBe('집이 시장을 짓습니다.');
    expect(resolveKoreanParticles('창고을(를) 짓습니다.'))
      .toBe('창고를 짓습니다.');
    expect(resolveKoreanParticles('Aurelia이(가) Dawnrest을(를) 도왔습니다.'))
      .toBe('Aurelia가 Dawnrest를 도왔습니다.');
    expect(resolveKoreanParticles('3이(가) 2와(과) 20을(를) 셉니다.'))
      .toBe('3이 2와 20을 셉니다.');
    expect(resolveKoreanParticles('English text is untouched.')).toBe('English text is untouched.');
  });

  test('chooses Korean particles from English final sounds l, m, n and ng only', () => {
    expect(resolveKoreanParticles('Hearthwood을(를) 세웠습니다.')).toBe('Hearthwood를 세웠습니다.');
    expect(resolveKoreanParticles('Eskmoor이(가) 공격합니다.')).toBe('Eskmoor가 공격합니다.');
    expect(resolveKoreanParticles('Velamark이(가) 공격합니다.')).toBe('Velamark가 공격합니다.');
    expect(resolveKoreanParticles('Cindrahaven이(가) 공격합니다.')).toBe('Cindrahaven이 공격합니다.');
    expect(resolveKoreanParticles('Bramblespring을(를) 지켰습니다.')).toBe('Bramblespring을 지켰습니다.');
    expect(hasBatchim('Cindram')).toBe(true);
    expect(hasBatchim('Cindral')).toBe(true);
    expect(hasBatchim('Cindrang')).toBe(true);
    expect(hasBatchim('Cindrar')).toBe(false);
    expect(hasBatchim('Cindrak')).toBe(false);
  });

  test('English unit-built notices are grammatical for every unit', () => {
    expect(STRINGS.en['event.unitBuilt']).toBe('{settlement} trained {unit}.');
    expect(STRINGS.en['event.unitTrained.scout']).toBe('a Scout');
    expect(STRINGS.en['event.unitTrained.warriors']).toBe('Warriors');
    expect(STRINGS.en['event.unitTrained.settlers']).toBe('Settlers');
    expect(STRINGS.ko['event.unitBuilt']).toContain('{unit}');
  });
});
