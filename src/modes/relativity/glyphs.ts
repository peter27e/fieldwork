const line = (d: string, extra = ''): string => `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>${extra}</svg>`;
const ring = (r: number, dash = ''): string => `<circle cx="12" cy="12" r="${r}" fill="none" stroke="currentColor" stroke-width="1.5"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
/** Tools of the left bar, 24 × 24. */
export const GLYPHS = {
  cruise: line('M3 17l5-5 4 3 8-9M15 6h5v5'),
  brake: line('M20 12H5M10 6l-6 6 6 6M20 6v12'),
  view: line('M3 12c3-5 6-7 9-7s6 2 9 7c-3 5-6 7-9 7s-6-2-9-7z', '<circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
  frame: line('M4 20L14 4M4 20l16-8M8 20h12M4 16V4'),
  flash: line('M13 3L6 13h5l-1 8 7-10h-5z'),
  look: line('M3 12c3-5 6-7 9-7s6 2 9 7c-3 5-6 7-9 7s-6-2-9-7z', '<circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
  map: line('M3 12h3M18 12h3', `<circle cx="12" cy="12" r="2.4" fill="currentColor"/>${ring(6)}${ring(9, '2 3')}`),
  clock: line('M12 7v5l3.5 2', ring(8.5)),
  body: line('M4 18C7 8 13 5 20 6M16 3l4 3-3 4', '<circle cx="4.5" cy="18.5" r="2" fill="currentColor"/>'),
  ray: line('M3 17l6-6c3-3 6-3 11-3M17 5l3 3-3 3M4 7l2 2M8 4v3'),
  fall: line('M12 3v11M8 10l4 4 4-4', '<ellipse cx="12" cy="18.5" rx="8" ry="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
  star: line('M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z'),
  planet: line('M4 15c4 2 12-1 16-7', '<circle cx="12" cy="12" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
  erase: line('M8 19l-4-4 10-10 6 6-8 8zM9 10l6 6M12 19h8'),
};
