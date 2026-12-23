/** Renders the result panel and the message from a share link, without a browser. */
import { afterAll, beforeAll, vi } from 'vitest';
import { STRINGS } from '../src/app/i18n.ts';
import { stateFromHash, toInput } from '../src/app/state.ts';
import { renderResult, type Handlers } from '../src/app/view.ts';
import { calculate, type UpdateFailure, type UpdateResult } from '../src/core/calculate.ts';
import type { Lang } from '../src/core/format.ts';
import { buildMessage } from '../src/core/message.ts';
import { InpcSeries, UdisSeries } from '../src/core/series.ts';
import { FakeNode, fakeDocument } from './fake-dom.ts';
import { inpcData, udisData } from './helpers.ts';

/** The INPC with months up to `last`, as someone would have seen it at the time. */
export const inpcUpTo = (last: string): InpcSeries => new InpcSeries({ ...inpcData, months: inpcData.months.filter((m) => m.month <= last) });

/** The data as of the audit, so later refreshes do not change these cases. */
const AUDIT_INPC = '2026-11';
const udis = new UdisSeries({ ...udisData, end: '2026-12-25', values: udisData.values.slice(0, 11589) });

beforeAll(() => {
  vi.stubGlobal('document', fakeDocument);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

export interface Screen {
  result: UpdateResult | UpdateFailure;
  root: FakeNode;
  text: string;
  message: string;
}

export function open(hash: string, lang: Lang = 'es', { today = '2026-12-23', inpcLast = AUDIT_INPC } = {}): Screen {
  const state = stateFromHash(`#${hash}`, today, lang);
  const result = calculate(toInput(state), { inpc: inpcUpTo(inpcLast), udis });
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
      data: { inpcLast, inpcDof: '2026-12-10', udisLast: '2026-12-25' },
      generatedOn: today,
    },
    {} as Handlers,
  );
  return { result, root, text: root.text, message };
}

export function ok(screen: Screen): UpdateResult {
  if (!screen.result.ok) throw new Error(screen.result.errors.join(', '));
  return screen.result;
}

export const green = (s: Screen): number => s.root.byClass('callout-ok').length + s.root.byClass('reading-ok').length;
