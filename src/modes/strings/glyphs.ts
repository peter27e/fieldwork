const line = (d: string, extra = ''): string => `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>${extra}</svg>`;
/** Tools of the left bar, 24 × 24. */
export const GLYPHS = {
  left: line('M20 8c-3-4-6 4-9 0s-4-1-6 0M8 5L4 8l4 3M5 18c4-3 10-3 14 0'),
  right: line('M4 8c3-4 6 4 9 0s4-1 6 0M16 5l4 3-4 3M5 18c4-3 10-3 14 0'),
  up: line('M12 21V4M8 8l4-4 4 4M5 20c0-2 14-2 14 0M5 14c0-2 14-2 14 0'),
  close: line('M5 12a7 7 0 1 1 3 5.7'),
  clear: line('M6 6l12 12M18 6L6 18'),
  everywhere: line('M4 6h16M4 12h16M4 18h16M6 4v16M12 4v16M18 4v16', '<circle cx="12" cy="12" r="2.4" fill="currentColor"/>'),
  swap: line('M4 8h13l-3-3M20 16H7l3 3'),
  follow: line('M3 12c4-6 14-6 18 0-4 6-14 6-18 0z', '<circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
};
