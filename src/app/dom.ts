export const sides = ['before', 'after'] as const;
export const sideLabels = { before: 'Before', after: 'After' } as const;

export const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function updateText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
