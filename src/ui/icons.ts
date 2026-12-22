/** 24×24 line icons, stroked with currentColor. */
const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  play: svg('<path d="M8 5.5v13l10-6.5z"/>'),
  pause: svg('<path d="M8 5v14M16 5v14"/>'),
  step: svg('<path d="M6 5.5v13l8-6.5zM17 5v14"/>'),
  stepBack: svg('<path d="M18 5.5v13l-8-6.5zM7 5v14"/>'),
  reverse: svg('<path d="M20 7H8l3-3M8 7l3 3M4 17h12l-3-3M16 17l-3 3"/>'),
  slower: svg('<path d="M15 6l-6 6 6 6"/>'),
  faster: svg('<path d="M9 6l6 6-6 6"/>'),
  reset: svg('<path d="M5 12a7 7 0 1 0 2.05-4.95M5 4v4h4"/>'),
  undo: svg('<path d="M9 7L5 11l4 4M5 11h9a5 5 0 0 1 0 10h-2"/>'),
  redo: svg('<path d="M15 7l4 4-4 4M19 11h-9a5 5 0 0 0 0 10h2"/>'),
  link: svg('<path d="M10 14l4-4M8.5 11.5l-2 2a3.5 3.5 0 0 0 5 5l2-2M15.5 12.5l2-2a3.5 3.5 0 0 0-5-5l-2 2"/>'),
  save: svg('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/>'),
  load: svg('<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19h14"/>'),
  info: svg('<circle cx="12" cy="12" r="8"/><path d="M12 11v6M12 7.5v.5"/>'),
  help: svg('<circle cx="12" cy="12" r="8"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 16.5v.5"/>'),
  guide: svg('<path d="M4 7l1.5 1.5L8 6M4 16l1.5 1.5L8 15M12 7.5h8M12 16.5h8"/>'),
  sigma: svg('<path d="M17 5H7l6 7-6 7h10"/>'),
  probe: svg('<circle cx="11" cy="11" r="5"/><path d="M15 15l5 5"/>'),
  home: svg('<path d="M4 11l8-6 8 6M6 10v9h12v-9"/>'),
  hide: svg('<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/>'),
};
