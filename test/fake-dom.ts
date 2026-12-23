/**
 * The smallest DOM that src/app/view.ts needs, so the text on screen can be
 * tested without a browser or a new dependency. It only keeps the tree and
 * its text; layout and events are covered by scripts/screenshots.ts.
 */
const BLOCKS = new Set(['li', 'p', 'h2', 'section', 'div', 'ol', 'ul', 'blockquote', 'textarea', 'dt', 'dd']);

export class FakeNode {
  readonly tag: string;
  readonly attrs = new Map<string, string>();
  children: (FakeNode | string)[] = [];
  innerHTML = '';

  constructor(tag: string) {
    this.tag = tag;
  }

  set className(value: string) {
    this.attrs.set('class', value);
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  addEventListener(): void {
    // Events are not simulated.
  }

  appendChild(child: FakeNode | string): void {
    this.children.push(child);
  }

  replaceChildren(): void {
    this.children = [];
  }

  get text(): string {
    const inner = this.children.map((c) => (typeof c === 'string' ? c : c.text)).join('');
    return BLOCKS.has(this.tag) ? `${inner}\n` : inner;
  }

  /** Every element whose class list contains `name`. */
  byClass(name: string): FakeNode[] {
    const own = (this.attrs.get('class') ?? '').split(' ').includes(name) ? [this] : [];
    return [...own, ...this.children.flatMap((c) => (typeof c === 'string' ? [] : c.byClass(name)))];
  }
}

export const fakeDocument = {
  createElement: (tag: string) => new FakeNode(tag),
  createTextNode: (text: string) => text,
};
