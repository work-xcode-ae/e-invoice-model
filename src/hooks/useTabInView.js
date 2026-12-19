import { useEffect } from 'react';

/** On a phone the menu is a strip: keep the open tab visible. */
export function useTabInView(selector, dep) {
  useEffect(() => {
    const el = document.querySelector(selector); const strip = el?.parentElement;
    if (strip && strip.scrollWidth > strip.clientWidth) { const a = el.getBoundingClientRect(); const b = strip.getBoundingClientRect(); strip.scrollLeft += a.left - b.left - (b.width - a.width) / 2; }
  }, [selector, dep]);
}
