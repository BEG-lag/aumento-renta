/**
 * Regressions from the audit of December 23, 2026. Each case is the input,
 * amount and date of a finding, with its legal basis. The screen is rendered
 * from the same link a user would open, and the message is the one they send.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { STRINGS } from '../src/app/i18n.ts';
import { stateFromHash, toInput } from '../src/app/state.ts';
import { renderResult, type Handlers } from '../src/app/view.ts';
import { calculate, NEW_LAW_IN_FORCE, NEW_LAW_PUBLISHED, parseAmount, type UpdateFailure, type UpdateResult } from '../src/core/calculate.ts';
import { addDays } from '../src/core/dates.ts';
import type { Lang } from '../src/core/format.ts';
import { buildMessage } from '../src/core/message.ts';
import { InpcSeries, UdisSeries } from '../src/core/series.ts';
import { FakeNode, fakeDocument } from './fake-dom.ts';
import { inpcData, udisData } from './helpers.ts';

/** The data as of the audit, so later refreshes do not change these cases. */
const series = {
  inpc: new InpcSeries({ ...inpcData, months: inpcData.months.filter((m) => m.month <= '2026-11') }),
  udis: new UdisSeries({ ...udisData, end: '2026-12-25', values: udisData.values.slice(0, 11589) }),
};

beforeAll(() => {
  vi.stubGlobal('document', fakeDocument);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

interface Screen {
  result: UpdateResult | UpdateFailure;
  root: FakeNode;
  text: string;
  message: string;
}

function open(hash: string, lang: Lang = 'es', today = '2026-12-23'): Screen {
  const state = stateFromHash(`#${hash}`, today, lang);
  const result = calculate(toInput(state), series);
  const message = result.ok ? buildMessage(result, { lang, role: 'tenant', url: 'URL' }) : '';
  const root = new FakeNode('main');
  renderResult(
    root as unknown as HTMLElement,
    {
      t: STRINGS[lang],
      lang,
      state,
      result,
      loadingUdis: false,
      shareUrl: 'URL',
      message,
      emailHref: '',
      whatsappHref: '',
      data: { inpcLast: '2026-11', inpcDof: '2026-12-10', udisLast: '2026-12-25' },
      generatedOn: today,
    },
    {} as Handlers,
  );
  return { result, root, text: root.text, message };
}

function ok(screen: Screen): UpdateResult {
  if (!screen.result.ok) throw new Error(screen.result.errors.join(', '));
  return screen.result;
}

const green = (s: Screen): number => s.root.byClass('callout-ok').length + s.root.byClass('reading-ok').length;

describe('finding 1: the new law is published (Gaceta Oficial CDMX no. 2014, 21/12/2026)', () => {
  it('no longer says it is unpublished, and links the Gaceta', () => {
    for (const lang of ['es', 'en'] as const) {
      const s = open('m=12000&a=2025-12-01&b=2026-12-01', lang);
      expect(s.text).not.toMatch(/Aún no se publica|not been published/);
      expect(s.text).toContain('2014');
      expect(s.text).toContain('[ESTIMADO');
      expect(s.root.byClass('new-law')[0]?.text).toMatch(/19 de junio de 2027|June 19, 2027/);
    }
  });

  it('counts 180 days from publication (Segundo transitorio)', () => {
    expect(NEW_LAW_PUBLISHED).toBe('2026-12-21');
    expect(NEW_LAW_IN_FORCE).toBe('2027-06-19');
    expect(addDays(NEW_LAW_PUBLISHED, 180)).toBe(NEW_LAW_IN_FORCE);
  });

  it('the day before keeps the 2024 text; from that day it is not shown as the rule in force', () => {
    const before = open('m=12000&a=2026-06-18&b=2027-06-18');
    expect(ok(before).cap.regime).toBe('civil-code-2024');
    expect(before.root.byClass('quote')).toHaveLength(1);
    const after = open('m=12000&a=2026-06-19&b=2027-06-19&pk=percent&pv=3.8');
    expect(ok(after).cap.regime).toBe('rent-law-2026');
    expect(after.root.byClass('quote')).toHaveLength(0);
    expect(after.text).not.toContain('Banco de México en el año anterior');
    expect(after.text).toContain('art. 19');
    expect(after.text).toContain('art. 20');
    expect(after.text).toContain('tercero transitorio');
    expect(after.message).toContain('art. 19');
    expect(after.message).not.toContain('Código Civil para el Distrito Federal dice');
  });
});

describe('finding 2: a pending or provisional reading never gives a firm verdict', () => {
  it('$12,000 on 2027-01-01, 3.8%: inflation for 2026 is missing, so one reading of two', () => {
    const s = open('m=12000&i=inpc&a=2026-01-01&b=2027-01-01&p=published&pk=percent&pv=3.8');
    const { cap } = ok(s);
    expect(cap.readings).toHaveLength(1);
    expect(cap.firmReadings).toBe(1);
    expect(cap.complete).toBe(false);
    expect(s.text).not.toContain('con las dos lecturas');
    expect(s.root.byClass('callout-ok')).toHaveLength(0);
    expect(s.text).toContain('Lecturas definitivas: 1 de 2.');
    expect(s.text).toContain('Falta la inflación de 2026');
    expect(s.message).toContain('falta la inflación de 2026');
    const en = open('m=12000&a=2026-01-01&b=2027-01-01&pk=percent&pv=3.8', 'en');
    expect(en.text).not.toContain('under both readings');
    expect(en.text).toContain('Final readings: 1 of 2.');
  });

  it('an excess with a reading missing is not firm either', () => {
    const s = open('m=12000&a=2026-01-01&b=2027-01-01&pk=percent&pv=5');
    expect(s.root.byClass('callout-bad')).toHaveLength(0);
    expect(s.text).not.toContain('excede el tope con las dos lecturas');
  });

  it('for 2030 no reading is final and nothing is green', () => {
    const s = open('m=12000&a=2029-01-01&b=2030-01-01&pk=percent&pv=3.8');
    expect(ok(s).cap.firmReadings).toBe(0);
    expect(green(s)).toBe(0);
    expect(s.text).toContain('Lecturas definitivas: 0 de 2.');
  });

  it('a provisional update gets no green mark even if the readings are final (UDIS for 2026-12-28)', () => {
    const s = open('m=12000&i=udis&a=2025-12-28&b=2026-12-28');
    expect(ok(s).provisional).toBe(true);
    expect(ok(s).cap.complete).toBe(true);
    expect(green(s)).toBe(0);
  });

  it('with both readings the verdict is still firm', () => {
    const s = open('m=12000&a=2025-12-01&b=2026-12-01&pk=percent&pv=8');
    expect(ok(s).cap.complete).toBe(true);
    expect(s.text).toContain('La propuesta excede el tope con las dos lecturas.');
    expect(open('m=12000&a=2025-12-01&b=2026-12-01&pk=percent&pv=3').root.byClass('callout-ok')).toHaveLength(1);
  });
});

describe('finding 3: the maximum rent on screen and the reported percentage are within the cap', () => {
  it('$10,000 for 2026-01-01: proposing the maximum shown, $10,379.92, is within reading 2', () => {
    // Nov 2024 to Nov 2025; the exact cap rounds to $10,379.92, the figure on screen
    const s = open('m=10000&a=2025-01-01&b=2026-01-01&pk=newRent&pv=10379.92');
    const { cap } = ok(s);
    expect(cap.readings[1]?.cap.formatted).toBe('$10,379.92');
    expect(cap.readings.map((c) => c.proposalWithin)).toEqual([false, true]);
    expect(cap.proposalVerdict).toBe('depends');
  });

  it('$12,000 for 2027-01-01: 3.88%, the inflation INEGI reported for November 2026, is within reading 2', () => {
    // Exact 148.176 / 142.645 = 3.87746%; art. 2448 D says "la inflación reportada". 12,000 x 1.0388 = $12,465.60
    const s = open('m=12000&a=2026-01-01&b=2027-01-01&pk=percent&pv=3.88');
    const reading = ok(s).cap.readings[0];
    expect(reading?.proposalWithin).toBe(true);
    expect(reading?.cap.formatted).toBe('$12,465.29');
    expect(reading?.limit.formatted).toBe('$12,465.60');
    expect(s.text).toContain('$12,465.60');
    expect(s.text).toContain('dos decimales');
  });

  it('one centavo above the limit is above the cap', () => {
    expect(ok(open('m=12000&a=2026-01-01&b=2027-01-01&pk=newRent&pv=12465.60')).cap.readings[0]?.proposalWithin).toBe(true);
    expect(ok(open('m=12000&a=2026-01-01&b=2027-01-01&pk=newRent&pv=12465.61')).cap.readings[0]?.proposalWithin).toBe(false);
  });
});

describe('finding 4: a provisional UDIS or CFF result says how many months it covers', () => {
  it('UDIS, 2026-07-01 to 2027-07-01: 5 of 12 months', () => {
    const s = open('m=12000&i=udis&a=2026-07-01&b=2027-07-01&pk=percent&pv=3.5');
    const r = ok(s);
    expect(r.updated.formatted).toBe('$12,237.18');
    expect(r.notes).toContainEqual({ code: 'partial-udis', covered: 5, needed: 12, missingFrom: '2026-12-26', missingTo: '2027-07-01' });
    expect(s.text).toContain('5 de los 12 meses');
    expect(s.message).toContain('5 de los 12 meses');
    expect(s.text).not.toContain('La actualización por UDIS está dentro del tope');
  });

  it('CFF, same dates: 5 of 12 months', () => {
    const s = open('m=12000&i=inpc&a=2026-07-01&b=2027-07-01&p=cff');
    const r = ok(s);
    expect(r.updated.formatted).toBe('$12,251.77');
    expect(r.notes).toContainEqual({ code: 'partial-inpc', covered: 5, needed: 12, missingFrom: '2026-12', missingTo: '2027-06', provisional: true });
    expect(s.text).toContain('5 de los 12 meses');
    expect(s.message).toContain('5 de los 12 meses');
    expect(open('m=12000&a=2026-07-01&b=2027-07-01&p=cff', 'en').message).toContain('5 of the 12 months');
  });

  it('the default convention moves both months, so it always covers the whole span', () => {
    expect(ok(open('m=12000&a=2026-07-01&b=2027-07-01')).notes.map((n) => n.code)).toEqual(['provisional-inpc']);
  });
});

describe('finding 5: CFF art. 17-A leaves a month out when the rent goes up in the first days of the month', () => {
  it('2025-12-01 to 2026-12-01 compares 11 of 12 months and says so, without changing the amount', () => {
    const s = open('m=12000&a=2025-12-01&b=2026-12-01&p=cff');
    const r = ok(s);
    expect(r.updated.formatted).toBe('$12,368.55');
    expect(r.provisional).toBe(false);
    expect(r.notes).toContainEqual({ code: 'partial-inpc', covered: 11, needed: 12, missingFrom: '2026-11', missingTo: '2026-11', provisional: false });
    expect(s.text).toContain('11 de los 12 meses');
    expect(s.message).toContain('11 de los 12 meses');
  });

  it('on the 15th there is nothing to warn about', () => {
    expect(ok(open('m=12000&a=2025-11-15&b=2026-11-15&p=cff')).notes).toEqual([]);
  });
});

describe('finding 6: once a year (art. 2448 D, first paragraph) comes before the inflation cap', () => {
  it('1% after six months: no green, and the message says it', () => {
    const s = open('m=12000&a=2026-01-01&b=2026-07-01&pk=percent&pv=1');
    expect(ok(s).cap.frequency).toBe('less-than-a-year');
    expect(green(s)).toBe(0);
    expect(s.text).not.toContain('está dentro del tope');
    expect(s.text).toContain('6 meses completos');
    expect(s.text).toContain('1 de enero de 2027');
    expect(s.message).toContain('una vez al año');
    expect(s.message).toContain('6 meses completos');
    expect(open('m=12000&a=2026-01-01&b=2026-07-01&pk=percent&pv=1', 'en').message).toContain('once a year');
  });

  it('also without a proposal', () => {
    const s = open('m=12000&a=2026-01-01&b=2026-07-01');
    expect(green(s)).toBe(0);
    expect(s.text).not.toContain('está dentro del tope');
  });

  it('does not apply to shops or other states', () => {
    for (const where of ['u=commercial', 'e=other']) {
      const s = open(`m=12000&a=2026-01-01&b=2026-07-01&${where}`);
      expect(s.text).not.toContain('una vez al año');
      expect(s.message).not.toContain('una vez al año');
    }
  });
});

describe('finding 7: smaller texts', () => {
  it('more than a year without increases: no conclusion, because the law does not settle it', () => {
    const s = open('m=12000&a=2024-12-01&b=2026-12-01');
    expect(s.text).toContain('$12,894.38');
    expect(s.text).not.toContain('no podría pasar');
    expect(s.text).toContain('no aclara');
  });

  it('UDIS for a home: warns about the national currency rule (art. 2448 D, first paragraph)', () => {
    expect(open('m=12000&i=udis&a=2025-12-01&b=2026-12-01').text).toContain('moneda nacional');
    expect(open('m=12000&i=udis&a=2025-12-01&b=2026-12-01&e=other').text).not.toContain('moneda nacional');
  });

  it('the default convention is labelled as an assumption, not as the most common one', () => {
    expect(STRINGS.es.periodHelp.published).toContain('[SUPUESTO]');
    expect(STRINGS.es.periodHelp.published).not.toContain('más común');
    expect(STRINGS.es.periods.published).not.toContain('recomendado');
  });

  it('12.000 is not read as twelve pesos', () => {
    expect(parseAmount('12.000')).toBeNull();
    expect(parseAmount('1.200.000')).toBeNull();
    expect(parseAmount('12.00')?.toString()).toBe('12');
    expect(parseAmount('12000.505')?.toFixed(3)).toBe('12000.505');
  });

  it('a date error does not ask for the rent again', () => {
    const s = open('m=12000&a=2026-12-01&b=2025-12-01');
    expect(s.text).not.toContain('Escribe tu renta');
    expect(s.text).toContain('La fecha del aumento debe ser posterior al inicio.');
  });
});

describe('open legal questions are shown, not decided', () => {
  it('leases signed before 2024-08-29 and leases in force when the new law starts', () => {
    const s = open('m=12000&a=2025-12-01&b=2026-12-01&pk=percent&pv=3');
    const note = s.root.byClass('older-leases')[0]?.text ?? '';
    expect(note).toContain('29 de agosto de 2024');
    expect(note).toContain('tercero transitorio');
    expect(open('m=12000&a=2025-12-01&b=2026-12-01&u=commercial').root.byClass('older-leases')).toHaveLength(0);
  });

  it('other states: some do have a cap, and the local civil code decides', () => {
    expect(open('m=12000&a=2025-12-01&b=2026-12-01&e=other').text).toContain('Algunos estados sí ponen un tope');
    expect(open('m=12000&a=2025-12-01&b=2026-12-01&e=other', 'en').text).toContain('Some states do set a cap');
  });
});
