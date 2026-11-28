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

export function chambers(pulls: number, big = false): HTMLElement {
  const box = el('div', big ? 'chambers big' : 'chambers');
  box.title = `已扣扳机 ${pulls} 次`;
  for (let i = 0; i < 6; i++) box.append(el('i', i < pulls ? 'fired' : ''));
  return box;
}
