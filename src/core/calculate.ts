/**
 * The calculation: update an amount between two dates with the INPC or UDIS,
 * compare it with what the landlord proposes, and (for a home in Mexico City)
 * check the cap of Código Civil para el Distrito Federal art. 2448 D.
 *
 * Rounding rules (also in docs/fuentes.md):
 * 1. Index values are used exactly as published (decimal strings, no floats).
 * 2. The factor is the exact quotient of the two values. It is shown with 6
 *    decimals but never rounded inside the calculation.
 * 3. Money is rounded once, at the end, to centavos, half away from zero.
 * 4. Percentages are shown with 2 decimals, half away from zero.
 * 5. The CDMX cap is compared in centavos. The maximum rent uses the exact
 *    annual variation of the INPC, rounded to centavos, and the percentage as
 *    reported (2 decimals) is accepted too, because art. 2448 D speaks of the
 *    inflation "reportada". The limit is the higher of the two, and the app
 *    shows both when they differ: at most 0.005 percentage points apart.
 */
import { addMonths, addDays, compareDates, isDate, isMonth, monthDiff, monthOf, wholeMonthsBetween, yearOf } from './dates.ts';
import { money, type Money } from './money.ts';
import { Rational } from './rational.ts';
import type { IndexPoint, InpcSeries, UdisSeries } from './series.ts';

export type IndexKind = 'inpc' | 'udis';
/**
 * How the two INPC months are chosen:
 * - published: the latest INPC published by the increase date, against the
 *   same number of months earlier as there are between the two dates.
 * - cff: the month before each date (CFF art. 17-A convention); if the later
 *   one was not published by the increase date, the last one that was.
 * - calendar: December to December of the year before the increase.
 * - custom: two months chosen by the user.
 */
export type PeriodMode = 'published' | 'cff' | 'calendar' | 'custom';
export type ProposalKind = 'percent' | 'newRent' | 'increase';
export type Location = 'cdmx' | 'other';
export type PropertyUse = 'housing' | 'commercial';

export interface UpdateInput {
  amount: string;
  index: IndexKind;
  /** Start of the contract or date of the last increase, "YYYY-MM-DD". */
  startDate: string;
  /** Date the new rent applies (default: the anniversary), "YYYY-MM-DD". */
  increaseDate: string;
  period: PeriodMode;
  customFrom?: string;
  customTo?: string;
  proposal?: { kind: ProposalKind; value: string };
  location: Location;
  use: PropertyUse;
}

export type InputError =
  | 'amount'
  | 'start'
  | 'increase'
  | 'order'
  | 'span'
  | 'custom-from'
  | 'custom-to'
  | 'custom-order'
  | 'before-data'
  /** The INPC the CFF convention needs is not published yet. */
  | 'inpc-pending'
  /** CFF convention: the latest INPC at the increase date is the starting month itself. */
  | 'cff-same-month'
  | 'not-published'
  | 'proposal';

export type Note =
  /**
   * The INPC month the rule asks for is not published yet; the latest one was
   * used. `uncertain`: it is due after the increase date, so it may or may not be out by then.
   */
  | { code: 'provisional-inpc'; wanted: string; used: string; expected: string; uncertain?: true }
  /** The UDI of the increase date is not published yet; the latest one was used. */
  | { code: 'provisional-udis'; wanted: string; used: string }
  /** The INPC months compared are fewer than the months between the dates (CFF convention). */
  | { code: 'partial-inpc'; covered: number; needed: number; missingFrom: string; missingTo: string; provisional: boolean; uncertain?: true }
  /** The UDIS published so far do not reach the increase date. `covered` is in whole months. */
  | { code: 'partial-udis'; covered: number; needed: number; missingFrom: string; missingTo: string }
  /** December to December or chosen months: not as many months as between the dates. */
  | { code: 'span-differs'; compared: number; between: number }
  /** The December index was published after the increase date. */
  | { code: 'published-after'; month: string; published: string }
  /** The index went down: the updated amount is lower. */
  | { code: 'deflation' }
  /** A value comes from INEGI's re-based series (before August 2018). */
  | { code: 'rebased'; months: string[] }
  /** A value was corrected by a DOF "Nota aclaratoria". */
  | { code: 'corrected'; month: string; note: number; date: string };

export interface AnnualInflation {
  reading: 'calendar-year' | 'last-12';
  /** For calendar-year: the year measured. */
  year?: number;
  from: IndexPoint;
  to: IndexPoint;
  /** Exact rate (0.0369 is 3.69 %). */
  exact: Rational;
  /** Rate rounded to 2 decimals of a percent, as reported (for display). */
  reported: Rational;
  provisional: boolean;
  /** When provisional: the month this reading needs, and when it is due. */
  missing?: { month: string; expected: string };
}

export interface PendingInflation {
  reading: 'calendar-year';
  year: number;
  /** Month that is missing and when it is due. */
  month: string;
  expected: string;
}

export interface ProposalResult {
  kind: ProposalKind;
  value: Rational;
  newRent: Money;
  increase: Money;
  /** Exact rate of the proposal. */
  rate: Rational;
  /** Proposal minus the index update (positive: above the update). */
  vsUpdate: Money;
}

export type CapStatus = 'applies' | 'other-state' | 'commercial' | 'before-reform';
export type Verdict = 'within' | 'exceeds' | 'depends';
/**
 * Text that governs on the increase date: art. 2448 D as amended in 2024, or
 * the decree of December 21, 2026 (new law, and art. 2448 D amended again).
 */
export type CapRegime = 'civil-code-2024' | 'rent-law-2026';

export interface CapReading {
  inflation: AnnualInflation;
  /** Highest new rent under this reading, with the exact variation. */
  cap: Money;
  /** Highest new rent accepted: `cap`, or the rent with the reported percentage if it is higher. */
  limit: Money;
  proposalWithin?: boolean;
  updateWithin: boolean;
}

/** Readings of "la inflación del año anterior" the app compares. */
export const CAP_READINGS = 2;

/** The first date is earlier than a decree whose effect on older leases is not settled. */
export type OlderLease = 'before-2024-reform' | 'before-2026-decree';

export interface CapResult {
  status: CapStatus;
  regime: CapRegime;
  readings: CapReading[];
  pending: PendingInflation[];
  /** Readings computed with the final index, out of CAP_READINGS. */
  firmReadings: number;
  /** True when no reading is pending or provisional. Without it no verdict is final. */
  complete: boolean;
  /** Whole months between the two dates. */
  months: number;
  /** Comparison of the readings available. Final only if `complete` and `frequency` allows an increase. */
  proposalVerdict?: Verdict;
  updateVerdict?: Verdict;
  /** 2448 D: rent can only be raised once a year. */
  frequency: 'ok' | 'less-than-a-year' | 'more-than-a-year';
  /** False when the proposal, or the update if there is none, does not raise the rent. */
  raises: boolean;
  /** An increase before 12 months: this comes before the cap. */
  tooSoon: boolean;
  olderLease: OlderLease[];
  /** The lease may have been signed after the 2026 decree and before it takes effect. */
  betweenDecree: boolean;
}

export interface UpdateResult {
  ok: true;
  input: UpdateInput;
  amount: Rational;
  index: IndexKind;
  from: IndexPoint;
  to: IndexPoint;
  /** Months between the two INPC months (INPC only). */
  months?: number;
  factor: Rational;
  /** factor - 1 */
  rate: Rational;
  current: Money;
  updated: Money;
  increase: Money;
  provisional: boolean;
  notes: Note[];
  inflation: AnnualInflation[];
  pendingInflation: PendingInflation[];
  proposal?: ProposalResult;
  cap: CapResult;
}

export interface UpdateFailure {
  ok: false;
  errors: InputError[];
}

export interface Series {
  inpc: InpcSeries;
  udis: UdisSeries | null;
}

/** First day the 2024 text of art. 2448 D applies (GOCDMX 28/08/2024, in force the next day). */
export const CAP_IN_FORCE = '2024-08-29';
/** Decree with the new rent law: Gaceta Oficial CDMX no. 2014, December 21, 2026, p. 4. */
export const NEW_LAW_PUBLISHED = '2026-12-21';
/** Date of the promulgation in the decree: the Tercero transitorio is about leases made before it. */
export const NEW_LAW_PROMULGATED = '2026-12-19';
/**
 * [ESTIMADO] Our count of the Segundo transitorio, "a los 180 días siguientes
 * de su publicación", in calendar days. The decree does not state the date.
 */
export const NEW_LAW_IN_FORCE = '2027-06-19';
const MAX_AMOUNT = Rational.of(1_000_000_000n);

/**
 * Parses "12,345.67", "$12345.67" or "12345" into an exact amount (Mexican
 * format). "12.000" is rejected: it is how other countries write twelve
 * thousand, and reading it as 12 pesos would be a silent mistake.
 */
export function parseAmount(value: string): Rational | null {
  const s = value.trim().replace(/^\$\s*/, '').replace(/\s+/g, '');
  if (/^\d{1,3}\.\d{3}$/.test(s)) return null;
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,6})?$/.test(s)) return null;
  return Rational.parse(s.replace(/,/g, ''));
}

/** Parses "5", "5.25" or "5.25 %" into a rate (0.0525). Negative values are allowed. */
export function parsePercent(value: string): Rational | null {
  const s = value.trim().replace(/\s*%$/, '');
  if (!/^-?\d+(\.\d{1,6})?$/.test(s)) return null;
  return Rational.parse(s).div(Rational.of(100));
}

/** Rounds a rate to 2 decimals of a percent (4 decimals of the fraction), half away from zero. */
export function reportedRate(rate: Rational): Rational {
  return rate.round(4);
}

/** "3.69" for 0.0369. */
export function percentText(rate: Rational, digits = 2): string {
  return rate.mul(Rational.of(100)).toFixed(digits);
}

function inpcPoint(series: InpcSeries, month: string): IndexPoint | null {
  return series.get(month) ?? null;
}

function annual(series: InpcSeries, fromMonth: string, toMonth: string, reading: AnnualInflation['reading'], provisional: boolean): AnnualInflation | null {
  const from = inpcPoint(series, fromMonth);
  const to = inpcPoint(series, toMonth);
  if (!from || !to) return null;
  const exact = to.exact.div(from.exact).sub(Rational.ONE);
  const result: AnnualInflation = { reading, from, to, exact, reported: reportedRate(exact), provisional };
  if (reading === 'calendar-year') result.year = Number(toMonth.slice(0, 4));
  return result;
}

/**
 * Annual inflation around an increase date, in the two readings of "la
 * inflación ... en el año anterior" (CCDF art. 2448 D): the previous
 * calendar year (December to December), and the latest 12 months published
 * by the increase date.
 */
export function referenceInflation(series: InpcSeries, increaseDate: string): { readings: AnnualInflation[]; pending: PendingInflation[] } {
  const readings: AnnualInflation[] = [];
  const pending: PendingInflation[] = [];
  const year = yearOf(increaseDate) - 1;
  const dec = `${year}-12`;
  if (series.has(dec)) {
    const a = annual(series, `${year - 1}-12`, dec, 'calendar-year', false);
    if (a) readings.push(a);
  } else {
    pending.push({ reading: 'calendar-year', year, month: dec, expected: series.publication(dec).date });
  }
  const wanted = series.latestPublishedBy(increaseDate);
  const used = compareDates(`${wanted}-01`, `${series.last}-01`) > 0 ? series.last : wanted;
  const b = annual(series, addMonths(used, -12), used, 'last-12', used !== wanted);
  if (b) {
    if (b.provisional) b.missing = { month: wanted, expected: series.publication(wanted).date };
    readings.push(b);
  }
  return { readings, pending };
}

interface Resolved {
  from: IndexPoint;
  to: IndexPoint;
  months?: number;
  provisional: boolean;
  notes: Note[];
}

function resolveInpc(input: UpdateInput, series: InpcSeries): Resolved | InputError[] {
  const notes: Note[] = [];
  let fromMonth: string;
  let toMonth: string;
  let provisional = false;
  let uncertain: { uncertain?: true } = {};
  const clamp = (target: string): string => {
    if (monthDiff(series.last, target) > 0) {
      provisional = true;
      const expected = series.publication(target).date;
      if (compareDates(expected, input.increaseDate) > 0) uncertain = { uncertain: true };
      notes.push({ code: 'provisional-inpc', wanted: target, used: series.last, expected, ...uncertain });
      return series.last;
    }
    return target;
  };
  switch (input.period) {
    case 'published': {
      const span = wholeMonthsBetween(input.startDate, input.increaseDate);
      if (span < 1) return ['span'];
      toMonth = clamp(series.latestPublishedBy(input.increaseDate));
      fromMonth = addMonths(toMonth, -span);
      break;
    }
    case 'cff': {
      fromMonth = addMonths(monthOf(input.startDate), -1);
      const wanted = addMonths(monthOf(input.increaseDate), -1);
      const published = series.latestPublishedBy(input.increaseDate);
      const target = monthDiff(published, wanted) > 0 ? published : wanted;
      toMonth = clamp(target);
      const covered = monthDiff(fromMonth, toMonth);
      const needed = wholeMonthsBetween(input.startDate, input.increaseDate);
      if (covered < 1) return [needed < 1 ? 'span' : toMonth !== target ? 'inpc-pending' : 'cff-same-month'];
      if (covered < needed) {
        notes.push({ code: 'partial-inpc', covered, needed, missingFrom: addMonths(toMonth, 1), missingTo: addMonths(fromMonth, needed), provisional, ...uncertain });
      }
      break;
    }
    case 'calendar': {
      const year = yearOf(input.increaseDate) - 1;
      const dec = `${year}-12`;
      if (series.has(dec)) {
        toMonth = dec;
        const published = series.publication(dec).date;
        if (compareDates(published, input.increaseDate) > 0) notes.push({ code: 'published-after', month: dec, published });
      } else {
        toMonth = clamp(dec);
      }
      fromMonth = addMonths(toMonth, -12);
      break;
    }
    case 'custom': {
      const errors: InputError[] = [];
      if (!input.customFrom || !isMonth(input.customFrom)) errors.push('custom-from');
      if (!input.customTo || !isMonth(input.customTo)) errors.push('custom-to');
      if (errors.length > 0 || !input.customFrom || !input.customTo) return errors;
      if (monthDiff(input.customFrom, input.customTo) < 1) return ['custom-order'];
      if (!series.has(input.customTo)) return monthDiff(series.last, input.customTo) > 0 ? ['not-published'] : ['before-data'];
      fromMonth = input.customFrom;
      toMonth = input.customTo;
      break;
    }
  }
  const from = series.get(fromMonth);
  const to = series.get(toMonth);
  if (!from || !to) return ['before-data'];
  if (input.period === 'calendar' || input.period === 'custom') {
    const compared = monthDiff(fromMonth, toMonth);
    const between = wholeMonthsBetween(input.startDate, input.increaseDate);
    if (compared !== between) notes.push({ code: 'span-differs', compared, between });
  }
  const rebased = [from, to].filter((p) => p.source === 'inegi-csv').map((p) => p.key);
  if (rebased.length > 0) notes.push({ code: 'rebased', months: rebased });
  for (const p of [from, to]) {
    if (p.correction) notes.push({ code: 'corrected', month: p.key, note: p.correction.note, date: p.correction.date });
  }
  return { from, to, months: monthDiff(fromMonth, toMonth), provisional, notes };
}

function resolveUdis(input: UpdateInput, series: UdisSeries | null): Resolved | InputError[] {
  if (!series) return ['before-data'];
  const notes: Note[] = [];
  const from = series.get(input.startDate);
  if (!from) return compareDates(input.startDate, series.first) < 0 ? ['before-data'] : ['not-published'];
  let toDate = input.increaseDate;
  let provisional = false;
  if (compareDates(toDate, series.last) > 0) {
    provisional = true;
    notes.push({ code: 'provisional-udis', wanted: toDate, used: series.last });
    const covered = wholeMonthsBetween(input.startDate, series.last);
    const needed = wholeMonthsBetween(input.startDate, toDate);
    if (covered < needed) notes.push({ code: 'partial-udis', covered, needed, missingFrom: addDays(series.last, 1), missingTo: toDate });
    toDate = series.last;
  }
  const to = series.get(toDate);
  if (!to) return ['before-data'];
  return { from, to, provisional, notes };
}

function proposalOf(input: UpdateInput, amount: Rational, updated: Money): ProposalResult | InputError | null {
  const p = input.proposal;
  if (!p || p.value.trim() === '') return null;
  let newRent: Rational;
  let value: Rational | null;
  switch (p.kind) {
    case 'percent':
      value = parsePercent(p.value);
      if (!value) return 'proposal';
      newRent = amount.mul(Rational.ONE.add(value));
      break;
    case 'newRent':
      value = parseAmount(p.value);
      if (!value) return 'proposal';
      newRent = value;
      break;
    case 'increase':
      value = parseAmount(p.value);
      if (!value) return 'proposal';
      newRent = amount.add(value);
      break;
  }
  const rent = money(newRent);
  return {
    kind: p.kind,
    value,
    newRent: rent,
    increase: money(newRent.sub(amount)),
    rate: newRent.div(amount).sub(Rational.ONE),
    vsUpdate: money(newRent.sub(Rational.of(updated.centavos, 100n))),
  };
}

function verdict(flags: boolean[]): Verdict | undefined {
  if (flags.length === 0) return undefined;
  if (flags.every(Boolean)) return 'within';
  if (flags.every((f) => !f)) return 'exceeds';
  return 'depends';
}

function capCheck(
  input: UpdateInput,
  amount: Rational,
  updated: Money,
  inflation: AnnualInflation[],
  pending: PendingInflation[],
  proposal: ProposalResult | undefined,
): CapResult {
  const span = wholeMonthsBetween(input.startDate, input.increaseDate);
  const frequency = span < 12 ? 'less-than-a-year' : span > 12 ? 'more-than-a-year' : 'ok';
  const status: CapStatus =
    input.location !== 'cdmx'
      ? 'other-state'
      : input.use !== 'housing'
        ? 'commercial'
        : compareDates(input.increaseDate, CAP_IN_FORCE) < 0
          ? 'before-reform'
          : 'applies';
  const regime: CapRegime = compareDates(input.increaseDate, NEW_LAW_IN_FORCE) < 0 ? 'civil-code-2024' : 'rent-law-2026';
  const raises = (proposal ? proposal.increase.centavos : updated.centavos - money(amount).centavos) > 0n;
  if (status !== 'applies') return { status, regime, readings: [], pending: [], firmReadings: 0, complete: false, months: span, frequency, raises, tooSoon: false, olderLease: [], betweenDecree: false };
  const readings: CapReading[] = inflation.map((inf) => {
    const cap = money(amount.mul(Rational.ONE.add(inf.exact)));
    const reported = money(amount.mul(Rational.ONE.add(inf.reported)));
    const limit = reported.centavos > cap.centavos ? reported : cap;
    const reading: CapReading = { inflation: inf, cap, limit, updateWithin: updated.centavos <= limit.centavos };
    if (proposal) reading.proposalWithin = proposal.newRent.centavos <= limit.centavos;
    return reading;
  });
  const firmReadings = readings.filter((r) => !r.inflation.provisional).length;
  const olderLease: OlderLease[] = [];
  if (compareDates(input.startDate, CAP_IN_FORCE) < 0) olderLease.push('before-2024-reform');
  if (regime === 'rent-law-2026' && compareDates(input.startDate, NEW_LAW_PROMULGATED) < 0) olderLease.push('before-2026-decree');
  const result: CapResult = {
    status,
    regime,
    readings,
    pending,
    firmReadings,
    complete: firmReadings === CAP_READINGS,
    months: span,
    frequency,
    raises,
    tooSoon: raises && frequency === 'less-than-a-year',
    olderLease,
    // An earlier first date rules it out: the lease already existed.
    betweenDecree: compareDates(input.startDate, NEW_LAW_PROMULGATED) >= 0,
  };
  const pv = proposal ? verdict(readings.map((r) => r.proposalWithin === true)) : undefined;
  if (pv) result.proposalVerdict = pv;
  const uv = verdict(readings.map((r) => r.updateWithin));
  if (uv) result.updateVerdict = uv;
  return result;
}

export function calculate(input: UpdateInput, series: Series): UpdateResult | UpdateFailure {
  const errors: InputError[] = [];
  const amount = parseAmount(input.amount);
  if (!amount || amount.isZero() || amount.gt(MAX_AMOUNT)) errors.push('amount');
  if (!isDate(input.startDate)) errors.push('start');
  if (!isDate(input.increaseDate)) errors.push('increase');
  if (errors.length === 0 && compareDates(input.startDate, input.increaseDate) >= 0) errors.push('order');
  if (errors.length > 0 || !amount) return { ok: false, errors };

  const resolved = input.index === 'inpc' ? resolveInpc(input, series.inpc) : resolveUdis(input, series.udis);
  if (Array.isArray(resolved)) return { ok: false, errors: resolved };

  const factor = resolved.to.exact.div(resolved.from.exact);
  const rate = factor.sub(Rational.ONE);
  const updatedExact = amount.mul(factor);
  const current = money(amount);
  const updated = money(updatedExact);
  const increase = money(updatedExact.sub(amount));
  const notes = [...resolved.notes];
  if (factor.lt(Rational.ONE)) notes.push({ code: 'deflation' });

  const proposal = proposalOf(input, amount, updated);
  if (typeof proposal === 'string') return { ok: false, errors: [proposal] };

  const { readings, pending } = referenceInflation(series.inpc, input.increaseDate);
  const cap = capCheck(input, amount, updated, readings, pending, proposal ?? undefined);

  const result: UpdateResult = {
    ok: true,
    input,
    amount,
    index: input.index,
    from: resolved.from,
    to: resolved.to,
    factor,
    rate,
    current,
    updated,
    increase,
    provisional: resolved.provisional,
    notes,
    inflation: readings,
    pendingInflation: pending,
    cap,
  };
  if (resolved.months !== undefined) result.months = resolved.months;
  if (proposal) result.proposal = proposal;
  return result;
}
