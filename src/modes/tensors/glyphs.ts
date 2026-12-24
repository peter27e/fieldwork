const line = (d: string, extra = ''): string => `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>${extra}</svg>`;
/** Tools of the left bar, 24 × 24. */
export const GLYPHS = {
  hand: line('M5 4l5.5 14 2-5.5L18 10.5z'),
  axes: line('M7 17V4M7 17h13M7 17l-4 4M5 6l2-2 2 2M18 15l2 2-2 2'),
  main: line('M4 20L20 4M8 6l10 10', '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2.6"/>'),
  cutPull: line('M4 5h7v14H4zM14 12h7M18 9l3 3-3 3'),
  cutShear: line('M4 5h7v14H4zM16 19V6M13 9l3-3 3 3'),
  turn: line('M19 12a7 7 0 1 1-2.5-5.4M17 3v4h-4'),
  add: line('M12 3l7 4v8l-7 4-7-4V7zM5 7l7 4 7-4M12 11v8M20 17v5M17.5 19.5h5'),
  remove: line('M12 3l7 4v8l-7 4-7-4V7zM5 7l7 4 7-4M12 11v8M17 20h6'),
  poke: line('M3 12h11M10 8l4 4-4 4M18 5v14'),
  pivot: line('M12 13l-6 8h12zM12 13V4', '<circle cx="12" cy="11.5" r="1.8" fill="currentColor"/>'),
  float: line('M7 9l5-3 5 3v5l-5 3-5-3zM4 21c2-1.5 4-1.5 6 0M14 21c2-1.5 4-1.5 6 0'),
  hill: line('M2 18c4 0 5-10 10-10s6 10 10 10'),
  dent: line('M2 8c4 0 5 10 10 10S18 8 22 8'),
  path: line('M3 18c5-2 6-10 12-11h6M18 4l3 3-3 3', '<circle cx="3" cy="18" r="1.6" fill="currentColor"/>'),
  loop: line('M12 5c5 0 8 3 8 7s-3 7-8 7-8-3-8-7 3-7 8-7z', '<path d="M12 5l4-3M12 5l4 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>'),
  erase: line('M8 19l-4-4 10-10 6 6-8 8zM9 10l6 6M12 19h8'),
  walk: line('M12 8v6l-3 7M12 14l3 3v4M12 9l-4 3M12 9l3 3 3 1', '<circle cx="12.5" cy="4.5" r="2" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
};
