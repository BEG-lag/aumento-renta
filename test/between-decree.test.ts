/** Leases signed after the 2026 decree and before it takes effect: the decree does not say how it reaches them. */
import { describe, expect, it } from 'vitest';
import { ok, open } from './screen.ts';

const ES = 'Si tu contrato se firmó entre el 19 de diciembre de 2026 y el 18 de junio de 2027 [ESTIMADO], el decreto no dice expresamente cómo se le aplica la reforma. Consúltalo antes de decidir.';
const at = (a: string, b: string, more = ''): ReturnType<typeof open> => open(`m=12000&a=${a}&b=${b}${more}`, 'es');

describe('lease signed between the decree and the new law', () => {
  it('warns from the day of the promulgation, on screen and in the message', () => {
    for (const start of ['2026-12-19', '2027-01-15', '2027-06-18']) {
      const s = at(start, '2028-06-20');
      expect(s.text).toContain(ES);
      expect(s.message).toContain('el decreto no dice expresamente cómo se le aplica la reforma');
    }
  });

  it('also when the first date is a later increase of that lease', () => {
    expect(at('2028-01-15', '2029-01-15').text).toContain(ES);
  });

  it('not for an older lease, which has its own warning', () => {
    const s = at('2026-12-18', '2027-12-18');
    expect(ok(s).cap.olderLease).toEqual(['before-2026-decree']);
    expect(s.text).not.toContain('no dice expresamente cómo se le aplica');
  });

  it('not outside homes in Mexico City', () => {
    expect(ok(at('2027-01-15', '2028-01-15')).cap.status).toBe('applies');
    for (const more of ['&u=commercial', '&e=other']) expect(at('2027-01-15', '2028-01-15', more).text).not.toContain(ES);
  });

  it('before the new law takes effect, the message does not bring it up', () => {
    const s = at('2026-12-20', '2027-05-20');
    expect(s.text).toContain(ES);
    expect(s.message).not.toContain('cómo se le aplica la reforma');
  });

  it('in English', () => {
    expect(open('m=12000&a=2027-01-15&b=2028-01-15', 'en').text).toContain('If your lease was signed between December 19, 2026 and June 18, 2027');
  });
});
