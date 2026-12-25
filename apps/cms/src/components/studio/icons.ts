// Small drawings for the block panel: people pick by shape, not by name.
const box = (x: number, y: number, w: number, h: number, strong = false) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="currentColor" opacity="${strong ? 0.75 : 0.28}"/>`
const line = (x: number, y: number, w: number) => `<rect x="${x}" y="${y}" width="${w}" height="3" rx="1.5" fill="currentColor" opacity=".6"/>`
const frame = '<rect x="1" y="1" width="62" height="38" rx="4" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".45"/>'
const play = '<path d="M27 13v14l12-7z" fill="currentColor" opacity=".8"/>'
const words = (text: string) => `<text x="32" y="27" text-anchor="middle" font-size="20" font-weight="700" fill="currentColor">${text}</text>`
const grid = (cols: number, rows: number) => {
  const w = (56 - (cols - 1) * 4) / cols
  const h = (32 - (rows - 1) * 4) / rows
  return Array.from({ length: cols * rows }, (_, i) => box(4 + (i % cols) * (w + 4), 4 + Math.floor(i / cols) * (h + 4), w, h)).join('')
}

const DRAWINGS: Record<string, string> = {
  section: frame + box(8, 10, 48, 20),
  free: frame + box(8, 7, 18, 12, true) + box(34, 20, 22, 13),
  cols2: grid(2, 1),
  cols3: grid(3, 1),
  heading: words('Aa'),
  text: line(8, 8, 48) + line(8, 16, 48) + line(8, 24, 48) + line(8, 32, 28),
  image: `${frame}<circle cx="20" cy="14" r="4" fill="currentColor" opacity=".6"/><path d="M8 33l16-13 9 7 8-6 15 12z" fill="currentColor" opacity=".45"/>`,
  button: '<rect x="8" y="11" width="48" height="18" rx="9" fill="currentColor" opacity=".7"/>',
  Hero: frame + play,
  WorkHero: box(1, 1, 62, 38) + line(10, 24, 28) + line(10, 31, 18),
  Services: grid(3, 1) + line(8, 28, 9) + line(28, 28, 9) + line(48, 28, 9),
  Awards: '<path d="M22 6h20v10a10 10 0 0 1-20 0zM29 26h6v5h6v3H23v-3h6z" fill="currentColor" opacity=".65"/>',
  ProjectGrid: grid(3, 2),
  ProjectLibrary: line(8, 4, 12) + line(26, 4, 12) + line(44, 4, 12) + `<g transform="translate(0 9) scale(1 .78)">${grid(3, 2)}</g>`,
  Testimonials: words('“ ”') + line(16, 31, 32),
  NewsList: box(4, 5, 16, 12) + line(26, 7, 32) + line(26, 13, 20) + box(4, 23, 16, 12) + line(26, 25, 32) + line(26, 31, 20),
  PageHero: box(1, 1, 62, 38) + line(16, 16, 32) + line(22, 23, 20),
  Tiles: box(4, 4, 34, 32) + box(42, 4, 18, 14) + box(42, 22, 18, 14),
  Band: box(1, 11, 62, 18) + line(12, 18, 40),
  Jobs: '<path d="M24 12V8h16v4h12v22H12V12zm3 0h10v-1H27z" fill="currentColor" opacity=".5"/>',
  Partners: [10, 25, 40, 54].map((x) => `<circle cx="${x}" cy="20" r="6" fill="currentColor" opacity=".45"/>`).join(''),
  ContactForm: box(8, 4, 48, 7) + box(8, 14, 48, 10) + box(8, 28, 20, 8, true),
  Video: box(1, 1, 62, 38) + play,
}

export const blockIcon = (id: string) =>
  `<svg viewBox="0 0 64 40" width="64" height="40" aria-hidden="true">${DRAWINGS[id] ?? frame + line(12, 14, 40) + line(12, 23, 28)}</svg>`
