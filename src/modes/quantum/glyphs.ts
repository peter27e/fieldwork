const line = (d: string, extra = ''): string => `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>${extra}</svg>`;
/** Tools of the left bar, 24 × 24. */
export const GLYPHS = {
  look: line('M3 12c3-5 6-7 9-7s6 2 9 7c-3 5-6 7-9 7s-6-2-9-7z', '<circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
  launch: line('M3 12c1.5 0 1.5-5 3-5s1.5 10 3 10 1.5-5 3-5h8M17 9l3 3-3 3'),
  wall: line('M4 19V8h16v11zM4 12h16M4 15.5h16M9 8v4M15 8v4M12 12v3.5M9 15.5V19M15 15.5V19'),
  well: line('M3 7h4c1 0 1.5 1 2 4s1 6 3 6 2.5-3 3-6 1-4 2-4h4'),
  erase: line('M8 19l-4-4 10-10 6 6-8 8zM9 10l6 6M12 19h8'),
  measure: line('M12 3v5M12 16v5M3 12h5M16 12h5', '<circle cx="12" cy="12" r="2" fill="currentColor"/>'),
  repeat: '<svg viewBox="0 0 24 24"><g fill="currentColor"><circle cx="6" cy="6" r="1.4"/><circle cx="7" cy="12" r="1.4"/><circle cx="5.5" cy="17.5" r="1.4"/><circle cx="12" cy="4.5" r="1.4"/><circle cx="12.5" cy="10" r="1.4"/><circle cx="11.5" cy="15" r="1.4"/><circle cx="13" cy="19.5" r="1.4"/><circle cx="18" cy="7" r="1.4"/><circle cx="18.5" cy="13" r="1.4"/><circle cx="17.5" cy="18" r="1.4"/></g></svg>',
  pulse: line('M2 12h4c.8 0 .8-7 2-7s1.2 14 2.4 14S11.6 5 12.8 5s1.2 14 2.4 14 1.2-7 2-7h4.8'),
  cut: line('M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12z', '<path d="M12 3.5v8.5h8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2"/>'),
};
