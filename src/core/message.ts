/**
 * The ready-to-send message (WhatsApp, email, print). Polite and neutral: it
 * states the official values and the arithmetic, never a legal conclusion.
 */
import { CAP_IN_FORCE, NEW_LAW_IN_FORCE, NEW_LAW_PROMULGATED, type UpdateResult } from './calculate.ts';
import { addDays } from './dates.ts';
import { dateLong, monthName, percent, pointLabel, type Lang } from './format.ts';
import { indexText } from './format.ts';

export type Role = 'tenant' | 'landlord';

/** An amount without its sign, for sentences that already say "menos" or "reducción". */
const unsigned = (formatted: string): string => formatted.replace('-', '');

function indexPhrase(r: UpdateResult, lang: Lang): string {
  const from = `${pointLabel(r.from, lang)} (${indexText(r.from)})`;
  const to = `${pointLabel(r.to, lang)} (${indexText(r.to)})`;
  if (r.index === 'inpc') {
    return lang === 'es'
      ? `Con el Índice Nacional de Precios al Consumidor (INPC) que publica el INEGI en el Diario Oficial de la Federación, de ${from} a ${to}, la inflación del periodo fue de ${percent(r.rate)}.`
      : `Using the National Consumer Price Index (INPC) published by INEGI in the Diario Oficial de la Federación, from ${from} to ${to}, inflation for the period was ${percent(r.rate)}.`;
  }
  return lang === 'es'
    ? `Con el valor de la UDI que publica el Banco de México en el Diario Oficial de la Federación, del ${from} al ${to}, la variación fue de ${percent(r.rate)}.`
    : `Using the UDI value published by Banco de México in the Diario Oficial de la Federación, from ${from} to ${to}, the change was ${percent(r.rate)}.`;
}

function capPhrase(r: UpdateResult, lang: Lang): string | null {
  if (r.cap.status !== 'applies' || r.cap.readings.length === 0) return null;
  const parts = r.cap.readings.map((reading) => {
    const inf = reading.inflation;
    if (inf.reading === 'calendar-year') {
      return lang === 'es'
        ? `${percent(inf.reported)} en ${inf.year ?? ''}, de diciembre a diciembre`
        : `${percent(inf.reported)} in ${inf.year ?? ''}, December to December`;
    }
    return lang === 'es'
      ? `${percent(inf.reported)} en los 12 meses a ${monthName(inf.to.key, lang)}`
      : `${percent(inf.reported)} in the 12 months to ${monthName(inf.to.key, lang)}`;
  });
  if (r.cap.regime === 'rent-law-2026') {
    const date = dateLong(NEW_LAW_IN_FORCE, lang);
    return lang === 'es'
      ? `Para vivienda en la Ciudad de México, la ley publicada en la Gaceta Oficial el 21 de diciembre de 2026, que entraría en vigor el ${date} [ESTIMADO], limita el aumento a la inflación del año inmediato anterior que reporte el INEGI (art. 19) (${parts.join('; ')}).`
      : `For homes in Mexico City, the law published in the Official Gazette on December 21, 2026, expected to take effect on ${date} [ESTIMADO: estimate], limits the increase to the inflation reported by INEGI for the immediately preceding year (art. 19) (${parts.join('; ')}).`;
  }
  return lang === 'es'
    ? `Para vivienda en la Ciudad de México, el artículo 2448 D del Código Civil para el Distrito Federal dice que el incremento de la renta no será mayor a la inflación del año anterior (${parts.join('; ')}).`
    : `For homes in Mexico City, article 2448 D of the Civil Code for the Federal District says the rent increase may not exceed the previous year's inflation (${parts.join('; ')}).`;
}

/** What the cap comparison is still waiting for. */
function missingPhrase(r: UpdateResult, lang: Lang): string | null {
  if (r.cap.status !== 'applies' || r.cap.complete) return null;
  const es = lang === 'es';
  const missing = [
    ...r.cap.pending.map((p) =>
      es
        ? `falta la inflación de ${p.year}, de diciembre a diciembre, que se publica a más tardar el ${dateLong(p.expected, lang)}`
        : `inflation for ${p.year}, December to December, is missing and is due by ${dateLong(p.expected, lang)}`,
    ),
    ...r.cap.readings.flatMap(({ inflation: { missing: m } }) =>
      m
        ? [
            es
              ? `la inflación de 12 meses es provisional, porque falta el INPC de ${monthName(m.month, lang)}, que se publica a más tardar el ${dateLong(m.expected, lang)}`
              : `the 12-month inflation is provisional, because the INPC for ${monthName(m.month, lang)} is missing and is due by ${dateLong(m.expected, lang)}`,
          ]
        : [],
    ),
  ];
  return es ? `La comparación con ese tope todavía no es definitiva: ${missing.join('; ')}.` : `The comparison with that cap is not final yet: ${missing.join('; ')}.`;
}

/** The once-a-year rule comes before the inflation cap; past a year, the cap is still for one year. */
function frequencyPhrase(r: UpdateResult, lang: Lang): string | null {
  if (r.cap.status !== 'applies') return null;
  const [from, to, n] = [dateLong(r.input.startDate, lang), dateLong(r.input.increaseDate, lang), r.cap.months];
  if (r.cap.tooSoon) {
    return lang === 'es'
      ? `Antes que el monto está el plazo: según el artículo 2448 D, primer párrafo, la renta de vivienda en la Ciudad de México "solo podrá ser aumentada anualmente", es decir, una vez al año, y del ${from} al ${to} hay ${n === 0 ? 'menos de un mes completo' : n === 1 ? '1 mes completo' : `${n} meses completos`}.`
      : `Timing comes before the amount: under article 2448 D, first paragraph, rent for a home in Mexico City can only be raised "anualmente", that is, once a year, and from ${from} to ${to} there ${n === 0 ? 'is less than one whole month' : n === 1 ? 'is 1 whole month' : `are ${n} whole months`}.`;
  }
  if (r.cap.frequency === 'more-than-a-year') {
    return lang === 'es'
      ? `Entre las dos fechas hay más de 12 meses y ese tope es de un solo año; la ley no aclara si se pueden acumular aumentos no aplicados.`
      : `There are more than 12 months between the two dates and that cap is for a single year; the law does not say whether skipped increases add up.`;
  }
  return null;
}

/** The first date is earlier than a decree: whether it reaches the lease is an open question. */
function olderLeasePhrase(r: UpdateResult, lang: Lang): string | null {
  const start = dateLong(r.input.startDate, lang);
  const parts = r.cap.olderLease.map((k) => {
    const date = dateLong(k === 'before-2024-reform' ? CAP_IN_FORCE : NEW_LAW_PROMULGATED, lang);
    if (lang === 'es') {
      return k === 'before-2024-reform'
        ? `anterior al ${date}, cuando entró en vigor el tope por inflación, y ese decreto no dice si alcanza a los contratos firmados antes`
        : `anterior al ${date}, cuando se promulgó la ley nueva, que conserva las cláusulas pactadas en los contratos previos sin aclarar si eso incluye los aumentos`;
    }
    return k === 'before-2024-reform'
      ? `before ${date}, when the inflation cap took effect, and that decree does not say whether it reaches leases signed earlier`
      : `before ${date}, when the new law was promulgated, which keeps the clauses agreed in earlier leases without saying whether that includes increases`;
  });
  if (parts.length === 0) return null;
  return lang === 'es'
    ? `El inicio o último aumento que tomo como base (${start}) es ${parts.join('; también es ')}. Por eso falta confirmar si esa fecha es la de firma del contrato.`
    : `The start or last increase used here (${start}) is ${parts.join('; it is also ')}. So it remains to be confirmed whether that is the date the lease was signed.`;
}

/** Only when the message relies on the new law: it does not say how it reaches a lease signed in between. */
function betweenDecreePhrase(r: UpdateResult, lang: Lang): string | null {
  if (!r.cap.betweenDecree || r.cap.regime !== 'rent-law-2026') return null;
  const [from, to] = [dateLong(NEW_LAW_PROMULGATED, lang), dateLong(addDays(NEW_LAW_IN_FORCE, -1), lang)];
  return lang === 'es'
    ? `Si el contrato se firmó entre el ${from} y el ${to} [ESTIMADO], el decreto no dice expresamente cómo se le aplica la reforma.`
    : `If the lease was signed between ${from} and ${to} [ESTIMADO: estimate], the decree does not expressly say how the reform applies to it.`;
}

/** How many months the calculation covers when it is not the whole span. */
function partialPhrase(r: UpdateResult, lang: Lang): string | null {
  const differs = r.notes.find((n) => n.code === 'span-differs');
  if (differs) {
    const { compared, between } = differs;
    return lang === 'es'
      ? `Este cálculo compara ${compared} ${compared === 1 ? 'mes' : 'meses'} del INPC y entre las dos fechas hay ${between}: son ${compared < between ? 'menos' : 'más'} meses que los transcurridos.`
      : `This calculation compares ${compared} ${compared === 1 ? 'month' : 'months'} of the INPC and there are ${between} between the two dates: ${compared < between ? 'fewer' : 'more'} months than have passed.`;
  }
  const note = r.notes.find((n) => n.code === 'partial-inpc' || n.code === 'partial-udis');
  if (!note) return null;
  const es = lang === 'es';
  const covers = es
    ? `Este cálculo cubre ${note.covered} de los ${note.needed} meses entre las dos fechas`
    : `This calculation covers ${note.covered} of the ${note.needed} months between the two dates`;
  if (note.code === 'partial-udis') {
    return es
      ? `${covers}: falta la variación del ${dateLong(note.missingFrom, lang)} al ${dateLong(note.missingTo, lang)}, así que la renta definitiva será distinta.`
      : `${covers}: the change from ${dateLong(note.missingFrom, lang)} to ${dateLong(note.missingTo, lang)} is missing, so the final rent will be different.`;
  }
  const [a, b] = [monthName(note.missingFrom, lang), monthName(note.missingTo, lang)];
  const months = a === b ? a : es ? `${a} a ${b}` : `${a} to ${b}`;
  if (note.provisional) {
    return es
      ? `${covers}: falta el INPC de ${months}, así que la renta definitiva ${note.uncertain ? 'puede ser' : 'será'} distinta.`
      : `${covers}: the INPC for ${months} is missing, so the final rent ${note.uncertain ? 'may' : 'will'} be different.`;
  }
  return es
    ? `${covers}: no incluye el INPC de ${months}, que no se había publicado en la fecha del aumento.`
    : `${covers}: it leaves out the INPC for ${months}, which was not published by the increase date.`;
}

function provisionalPhrase(r: UpdateResult, lang: Lang): string | null {
  const note = r.notes.find((n) => n.code === 'provisional-inpc' || n.code === 'provisional-udis');
  if (!note) return null;
  if (note.code === 'provisional-inpc') {
    if (note.uncertain) {
      return lang === 'es'
        ? `Es un cálculo provisional: el INPC de ${monthName(note.wanted, lang)} puede publicarse antes o después de la fecha del aumento, a más tardar el ${dateLong(note.expected, lang)}.`
        : `This is provisional: the INPC for ${monthName(note.wanted, lang)} may be published before or after the increase date, by ${dateLong(note.expected, lang)} at the latest.`;
    }
    return lang === 'es'
      ? `Es un cálculo provisional: el INPC de ${monthName(note.wanted, lang)} se publica a más tardar el ${dateLong(note.expected, lang)}.`
      : `This is provisional: the INPC for ${monthName(note.wanted, lang)} is due by ${dateLong(note.expected, lang)}.`;
  }
  return lang === 'es'
    ? `Es un cálculo provisional: todavía no se publica el valor de la UDI del ${dateLong(note.wanted, lang)}.`
    : `This is provisional: the UDI value for ${dateLong(note.wanted, lang)} is not published yet.`;
}

export function buildMessage(r: UpdateResult, opts: { lang: Lang; role: Role; url: string }): string {
  const { lang, role, url } = opts;
  const when = dateLong(r.input.increaseDate, lang);
  const lines: string[] = [];
  if (lang === 'es') {
    lines.push(
      role === 'tenant'
        ? `Hola. Te escribo sobre la actualización de la renta que aplicaría a partir del ${when}.`
        : `Hola. Te escribo sobre la actualización de la renta a partir del ${when}.`,
    );
    lines.push('');
    lines.push(
      `${indexPhrase(r, lang)} Aplicada a la renta actual de ${r.current.formatted}, la renta actualizada ${role === 'tenant' ? 'sería de' : 'queda en'} ${r.updated.formatted}, es decir, ${unsigned(r.increase.formatted)} ${r.increase.centavos < 0n ? 'menos' : 'más'} al mes.`,
    );
  } else {
    lines.push(
      role === 'tenant'
        ? `Hi. I am writing about the rent update that would apply from ${when}.`
        : `Hi. I am writing about the rent update from ${when}.`,
    );
    lines.push('');
    lines.push(
      `${indexPhrase(r, lang)} Applied to the current rent of ${r.current.formatted}, the updated rent ${role === 'tenant' ? 'would be' : 'is'} ${r.updated.formatted}, that is, ${unsigned(r.increase.formatted)} ${r.increase.centavos < 0n ? 'less' : 'more'} per month.`,
    );
  }
  const provisional = provisionalPhrase(r, lang);
  const partial = partialPhrase(r, lang);
  const status = [provisional, partial].filter((s) => s !== null).join(' ');
  if (status) lines.push('', status);
  if (r.proposal) {
    const p = r.proposal;
    lines.push('');
    const amount = unsigned(p.increase.formatted);
    const rate = unsigned(percent(p.rate));
    const [es, tenant, sign] = [lang === 'es', role === 'tenant', p.increase.centavos];
    const intro = es
      ? `La ${tenant ? 'propuesta' : 'renta que propongo'}${tenant ? '' : ' es'} de ${p.newRent.formatted}`
      : tenant
        ? `The proposed rent of ${p.newRent.formatted} is`
        : `The rent I propose is ${p.newRent.formatted},`;
    if (sign === 0n) lines.push(es ? `${intro}${tenant ? ' es' : ','} igual a la renta actual.` : `${intro} the same as the current rent.`);
    else if (sign < 0n) {
      lines.push(es ? `${intro}${tenant ? ' equivale a' : ','} una reducción de ${rate} (${amount} menos al mes).` : `${intro} a decrease of ${rate} (${amount} less per month).`);
    } else {
      lines.push(es ? `${intro}${tenant ? ' equivale a' : ','} un aumento de ${rate} (${amount} al mes).` : `${intro} an increase of ${rate} (${amount} per month).`);
    }
  }
  const cap = capPhrase(r, lang);
  const frequency = frequencyPhrase(r, lang);
  if (frequency && r.cap.tooSoon) lines.push('', frequency);
  const limits = [cap, r.cap.tooSoon ? null : frequency, missingPhrase(r, lang)].filter((s) => s !== null);
  if (cap) lines.push('', limits.join(' '));
  const older = olderLeasePhrase(r, lang);
  if (older) lines.push('', older);
  const between = betweenDecreePhrase(r, lang);
  if (between) lines.push('', between);
  lines.push('');
  lines.push(
    lang === 'es'
      ? `Te comparto el cálculo con los valores oficiales y sus fuentes: ${url}`
      : `Here is the calculation with the official values and their sources: ${url}`,
  );
  lines.push('');
  lines.push(
    role === 'tenant'
      ? lang === 'es'
        ? '¿Lo platicamos? Gracias.'
        : 'Can we talk it over? Thank you.'
      : lang === 'es'
        ? 'Quedo a tus órdenes para cualquier duda. Saludos.'
        : 'Happy to answer any questions. Best regards.',
  );
  return lines.join('\n');
}

/** Subject line for the email. */
export function messageSubject(r: UpdateResult, lang: Lang): string {
  return lang === 'es' ? `Actualización de la renta a partir del ${dateLong(r.input.increaseDate, lang)}` : `Rent update from ${dateLong(r.input.increaseDate, lang)}`;
}
