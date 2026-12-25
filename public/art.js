// Drawings. Static markup only: nothing a player types ever reaches these strings.
export const TABO = `<svg viewBox="0 0 300 220" aria-hidden="true"><g transform="rotate(24 150 110)">
<path d="M196 74h78a17 17 0 0 1 17 17v2a17 17 0 0 1-17 17h-78z" fill="#1580cf"/>
<path d="M204 82h66a10 10 0 0 1 0 12h-66z" fill="#53b6fa"/>
<path d="M44 52h160l-16 124a18 18 0 0 1-18 16H78a18 18 0 0 1-18-16z" fill="#219bf0"/>
<path d="M166 52h38l-16 124a18 18 0 0 1-18 16h-16z" fill="#1580cf"/>
<path d="M62 78h12l12 92H74z" fill="#8fd2ff"/>
<rect x="34" y="38" width="180" height="26" rx="13" fill="#53b6fa"/>
<rect x="48" y="45" width="152" height="12" rx="6" fill="#0d4f86"/></g></svg>`;

export const TSINELAS = `<svg viewBox="0 0 120 250" aria-hidden="true">
<path d="M60 4c34 0 50 30 48 66-2 30-10 46-8 78 2 40-4 96-40 96s-42-56-40-96c2-32-6-48-8-78C10 34 26 4 60 4z" fill="#b9152c"/>
<path d="M60 4c32 0 46 28 44 62-2 30-10 46-8 78 2 38-4 88-36 88s-38-50-36-88c2-32-6-48-8-78C14 32 28 4 60 4z" fill="#ff5267"/>
<path d="M60 48C44 66 30 92 27 128M60 48c16 18 30 44 33 80" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round"/>
<circle cx="60" cy="47" r="9" fill="#ffc21a"/></svg>`;

const svg = (d) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  pause: svg('<path d="M8 5v14M16 5v14"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  sound: svg('<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6"/>'),
  mute: svg('<path d="M4 9v6h4l5 4V5L8 9zM17 10l4 4M21 10l-4 4"/>'),
};
