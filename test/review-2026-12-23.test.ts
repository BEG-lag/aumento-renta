/**
 * Regressions from the second independent review of December 23, 2026, one
 * block per point. Base case: $12,000, INPC, latest published.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STRINGS } from '../src/app/i18n.ts';
import { addYears } from '../src/core/dates.ts';
import { exampleMarkdown, README_FILES } from '../scripts/readme-example.ts';
import { inpcData } from './helpers.ts';
import { green, inpcUpTo, ok, open } from './screen.ts';

const codes = (s: ReturnType<typeof open>): string[] => ok(s).notes.map((n) => n.code);

describe('1. from the 7th to the 9th the previous month may already be out (CFF art. 20: "dentro de los primeros diez días")', () => {
  const link = 'm=12000&a=2024-08-08&b=2025-08-08&pk=percent&pv=4.2';

  it('2025-08-08 with data to June 2025 is provisional in the result, the cap and the message', () => {
    const s = open(link, 'es', { today: '2025-08-01', inpcLast: '2025-06' });
    const r = ok(s);
    expect(r.updated.formatted).toBe('$12,518.09');
    expect(r.provisional).toBe(true);
    expect(r.cap.complete).toBe(false);
    expect(green(s)).toBe(0);
    expect(s.root.byClass('badge')).toHaveLength(1);
    expect(s.text).not.toContain('con las dos lecturas');
    expect(s.text).toContain('puede publicarse antes o después de la fecha del aumento');
    expect(s.message).toContain('puede publicarse antes o después de la fecha del aumento');
    expect(s.message).toContain('todavía no es definitiva');
    expect(open(link, 'en', { today: '2025-08-01', inpcLast: '2025-06' }).message).toContain('may be published before or after the increase date');
  });

  it('with July 2025, published that same day, it is final and the verdict changes', () => {
    const r = ok(open(link, 'es', { today: '2025-08-13', inpcLast: '2025-07' }));
    expect(r.updated.formatted).toBe('$12,421.49');
    expect(r.provisional).toBe(false);
    expect(r.cap.proposalVerdict).toBe('depends');
  });

  it('the CFF convention too, and without promising a different rent', () => {
    const s = open(`${link}&p=cff`, 'es', { today: '2025-08-01', inpcLast: '2025-06' });
    expect(ok(s).provisional).toBe(true);
    expect(s.message).toContain('puede ser distinta');
  });

  it('starts on the 7th; on the 6th the result is final', () => {
    const at = (day: string): boolean => ok(open(`m=12000&a=2024-08-${day}&b=2025-08-${day}`, 'es', { inpcLast: '2025-06' })).provisional;
    expect(['06', '07', '08', '09', '10'].map(at)).toEqual([false, true, true, true, true]);
  });

  it('no real DOF date since August 2018 changes a result that was shown as final', () => {
    const days = inpcData.months.flatMap((m) => (m.dof ? [{ month: m.month, date: m.dof.date }] : []));
    expect(Math.min(...days.map((d) => Number(d.date.slice(8))))).toBeGreaterThanOrEqual(7);
    for (const { month, date } of days.slice(1)) {
      const before = inpcData.months[inpcData.months.findIndex((m) => m.month === month) - 1]?.month ?? '';
      for (const p of ['published', 'cff']) {
        const h = `m=12000&a=${addYears(date, -1)}&b=${date}&p=${p}`;
        const early = ok(open(h, 'es', { inpcLast: before }));
        if (!early.provisional) expect(early.updated).toEqual(ok(open(h, 'es', { inpcLast: month })).updated);
      }
      expect(inpcUpTo(before).latestPublishedBy(date)).toBe(month);
    }
  });
});

describe('2. more than 12 months: the message explains that the cap is for one year', () => {
  it('2024-12-01 to 2026-12-01, +7.45%', () => {
    const link = 'm=12000&a=2024-12-01&b=2026-12-01';
    expect(open(link).message).toContain('no aclara si se pueden acumular');
    expect(open(link, 'en').message).toContain('does not say whether skipped increases add up');
    expect(open('m=12000&a=2025-12-01&b=2026-12-01').message).not.toContain('acumular');
  });
});

describe('3. no double negatives in the message', () => {
  it('a lower index and a lower proposal', () => {
    const link = 'm=12000&a=2025-12-01&b=2026-12-01&p=custom&f=2026-04&t=2026-06&pk=percent&pv=-2';
    const es = open(link).message;
    expect(es).toMatch(/es decir, \$[\d,.]+ menos al mes/);
    expect(es).toContain('una reducción de 2.00% ($240.00 menos al mes)');
    expect(es).not.toMatch(/-\$|aumento de -/);
    const en = open(link, 'en').message;
    expect(en).toContain('a decrease of 2.00% ($240.00 less per month)');
    expect(en).not.toMatch(/-\$|increase of -/);
  });

  it('a proposal equal to the current rent', () => {
    expect(open('m=12000&a=2025-12-01&b=2026-12-01&pk=percent&pv=0').message).toContain('es igual a la renta actual');
  });
});

describe('4. December to December and chosen months: says when they do not match the dates', () => {
  it.each([
    ['m=12000&a=2024-12-01&b=2026-12-01&p=calendar', 'compara 12 meses del INPC y entre tus fechas hay 24', 'fewer'],
    ['m=12000&a=2025-12-01&b=2026-12-01&p=custom&f=2025-10&t=2026-04', 'compara 6 meses del INPC y entre tus fechas hay 12', 'fewer'],
    ['m=12000&a=2025-12-01&b=2026-12-01&p=custom&f=2024-10&t=2026-10', 'compara 24 meses del INPC y entre tus fechas hay 12', 'more'],
  ])('%s', (link, text, kind) => {
    const s = open(link);
    expect(codes(s)).toContain('span-differs');
    expect(s.text).toContain(text);
    expect(s.message).toContain(text.replace('tus fechas', 'las dos fechas'));
    expect(open(link, 'en').message).toContain(`${kind} months`);
  });

  it('nothing to say when they match', () => {
    expect(codes(open('m=12000&a=2025-12-01&b=2026-12-01&p=calendar'))).toEqual([]);
  });
});

describe('5. a first date before the reform or the promulgation is flagged next to the verdict and in the message', () => {
  it('2024-08-08, before 2024-08-29', () => {
    const s = open('m=12000&a=2024-08-08&b=2025-08-08&pk=percent&pv=4.2');
    const note = s.root.byClass('callout-warn').find((n) => n.byClass('older-leases').length > 0)?.text ?? '';
    expect(note).toContain('8 de agosto de 2024');
    expect(note).toContain('anterior al 29 de agosto de 2024');
    expect(note).toContain('falta confirmar si es la de firma');
    expect(s.text).not.toContain('no sabe cuándo se firmó');
    expect(s.text.indexOf('falta confirmar')).toBeLessThan(s.text.indexOf(STRINGS.es.capNote));
    expect(s.message).toContain('falta confirmar si esa fecha es la de firma');
  });

  it('2026-07-01 under the new law, before 2026-12-19', () => {
    const s = open('m=12000&a=2026-07-01&b=2027-07-01');
    expect(s.root.byClass('callout-warn').some((n) => n.byClass('older-leases').length > 0)).toBe(true);
    expect(s.message).toContain('anterior al 19 de diciembre de 2026');
    expect(open('m=12000&a=2026-07-01&b=2027-07-01', 'en').message).toContain('before December 19, 2026');
  });

  it('later dates keep the general note, and the message says nothing', () => {
    for (const link of ['m=12000&a=2025-12-01&b=2026-12-01', 'm=12000&a=2026-12-19&b=2027-12-19']) {
      const s = open(link);
      expect(s.root.byClass('callout-info').some((n) => n.byClass('older-leases').length > 0)).toBe(true);
      expect(s.message).not.toContain('falta confirmar');
    }
  });
});

describe('6 to 8. what the law does not say', () => {
  it('6. how to round', () => {
    expect(STRINGS.es.capNote).toMatch(/no dice cómo redondear.*\[SUPUESTO\]/);
    expect(STRINGS.en.capNote).toMatch(/does not say how to round.*\[SUPUESTO/);
  });

  it('7. art. 1, I, of the new law, without choosing a reading', () => {
    for (const lang of ['es', 'en'] as const) {
      expect(open('m=12000&a=2025-12-01&b=2026-12-01', lang).text).toContain('para el año inmediato anterior al de la celebración del contrato');
    }
  });

  it('8. whether the 180 days are calendar or working days', () => {
    expect(open('m=12000&a=2025-12-01&b=2026-12-01').text).toMatch(/no aclara si son naturales o hábiles.*posterior/);
    expect(open('m=12000&a=2025-12-01&b=2026-12-01', 'en').text).toMatch(/calendar or working days.*later/);
  });
});

describe('9. CFF with an INPC that is not published yet', () => {
  it('2026-12-23 to 2027-12-23 says the INPC is missing, not that the dates are too close', () => {
    const s = open('m=12000&a=2026-12-23&b=2027-12-23&p=cff');
    expect(s.text).toContain('Todavía no se publica el INPC');
    expect(s.text).not.toContain('al menos un mes completo');
  });

  it('dates in the past: 2026-10-01 to 2026-11-01, September was the latest at both ends', () => {
    expect(open('m=12000&a=2026-10-01&b=2026-11-01&p=cff').text).not.toContain('al menos un mes completo');
  });
});

describe('10. a pending reading', () => {
  it('does not announce two readings nor paint the available one green', () => {
    const s = open('m=12000&a=2026-01-01&b=2027-01-01&pk=percent&pv=3.8');
    expect(s.text).not.toContain('mostramos las dos lecturas');
    expect(green(s)).toBe(0);
    expect(open('m=12000&a=2026-01-01&b=2027-01-01&pk=percent&pv=3.8', 'en').text).not.toContain('both readings are shown');
    expect(open('m=12000&a=2026-07-01&b=2027-07-01').text).not.toContain('mostramos las dos lecturas');
  });

  it('with both final it does', () => {
    expect(open('m=12000&a=2025-12-01&b=2026-12-01').text).toContain('mostramos las dos lecturas');
  });
});

describe('11. the once-a-year limit is about increases', () => {
  it.each(['0', '-2'])('a proposal of %s percent after six months', (pv) => {
    const s = open(`m=12000&a=2026-01-01&b=2026-07-01&pk=percent&pv=${pv}`);
    expect(s.text).not.toContain('Antes del año');
    expect(s.message).not.toContain('una vez al año');
    expect(s.text).toContain('no sube la renta');
    expect(s.text).not.toContain('La actualización por INPC está dentro del tope');
  });

  it('a 1% increase still gets it, read as 12 months [SUPUESTO]', () => {
    const s = open('m=12000&a=2026-01-01&b=2026-07-01&pk=percent&pv=1');
    expect(s.text).toMatch(/Antes del año.*\[SUPUESTO\]/);
  });
});

describe('12. README', () => {
  it('the UDIS row uses the dates of the example', () => {
    expect(exampleMarkdown('es')).toContain('1 de diciembre de 2025 (8.');
    for (const lang of ['es', 'en'] as const) expect(exampleMarkdown(lang)).toContain('$12,469.47');
  });

  it('the new law was read after it was published, not on December 17', () => {
    expect(readFileSync(README_FILES.es, 'utf8')).not.toContain('17 de diciembre de 2026');
    expect(readFileSync(README_FILES.en, 'utf8')).not.toContain('17 Dec 2026');
  });
});

describe('December to December while December is missing', () => {
  it('the step names the months it uses, not December', () => {
    const link = 'm=12000&a=2026-01-15&b=2027-01-15&p=calendar';
    expect(open(link).text).toContain('por ahora, los 12 meses hasta el último INPC publicado');
    expect(open(link).text).not.toContain('Periodo: diciembre contra diciembre');
    expect(open(link, 'en').text).toContain('for now, the 12 months to the latest published INPC');
    expect(open('m=12000&a=2025-01-15&b=2026-01-15&p=calendar').text).toContain('Periodo: diciembre contra diciembre');
  });
});
