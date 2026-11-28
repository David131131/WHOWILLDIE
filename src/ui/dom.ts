export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** `?fast` in the URL speeds up every animation (handy for testing). */
export const SPEED = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fast') ? 0.05 : 1;
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms * SPEED));

export function overlay(content: HTMLElement[], cls = ''): HTMLElement {
  const o = el('div', `overlay ${cls}`);
  const box = el('div', 'box');
  box.append(...content);
  o.append(box);
  document.body.append(o);
  return o;
}

/** Fade an overlay out, then remove it. */
export function closeOverlay(o: HTMLElement, ms = 220): Promise<void> {
  o.classList.add('closing');
  return new Promise((r) =>
    setTimeout(() => {
      o.remove();
      r();
    }, ms * Math.max(SPEED, 0.2)),
  );
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
export function toast(msg: string): void {
  let t = document.querySelector<HTMLElement>('.toast');
  if (!t) {
    t = el('div', 'toast');
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t!.classList.remove('show'), 2600);
}

/** Six chambers: spent ones are drawn as empty holes. */
export function chambers(pulls: number, big = false): HTMLElement {
  const box = el('div', big ? 'chambers big' : 'chambers');
  setChambers(box, pulls);
  return box;
}

export function setChambers(box: HTMLElement, pulls: number): void {
  box.title = `已扣扳机 ${pulls} 次，下一枪中弹几率 1/${Math.max(1, 6 - pulls)}`;
  if (box.children.length !== 6) {
    box.replaceChildren();
    for (let i = 0; i < 6; i++) box.append(el('i'));
  }
  Array.from(box.children).forEach((c, i) => c.classList.toggle('fired', i < pulls));
}
