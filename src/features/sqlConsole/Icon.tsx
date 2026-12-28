// Keep console artwork in the lazy route instead of the shared admin bundle.
const paths = {
  alert: 'M12 4 2 21h20zM12 10v4m0 3h.01',
  align: 'M4 5h16M8 10h9M4 15h16M8 20h7',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  code: 'M14 2H6a2 2 0 0 0-2 2v16q0 2 2 2h12q2 0 2-2V8zM14 2v6h6M10 12l-2.5 2.5L10 17m4-5 2.5 2.5L14 17',
  copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2M15 5q0-2-2-2H5q-2 0-2 2v8q0 2 2 2',
  db: 'M4 6a8 3.5 0 1 0 16 0 8 3.5 0 1 0-16 0M4 6v12a8 3.5 0 0 0 16 0V6M4 12a8 3.5 0 0 0 16 0',
  down: 'm6 9 6 6 6-6',
  eye: 'M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  folder: 'M2.5 7q0-2 2-2H10l2.5 3H20q2 0 2 2v8q0 2-2 2H4.5q-2 0-2-2z',
  grid: 'M5 3.5h14q2 0 2 2v13q0 2-2 2H5q-2 0-2-2v-13q0-2 2-2M3 9h18M3 15h18M9 9v11M15 9v11',
  hash: 'M5 8h15M4 16h15M10 3 7 21M17 3l-3 18',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
  key: 'M20 5a5 5 0 0 0-8 5l-9 9v3h4v-3h3v-3l4-4a5 5 0 0 0 6-7M17 7h.01',
  left: 'm15 6-6 6 6 6',
  max: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  min: 'M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5',
  ok: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 12l3 3 5-6',
  pencil: 'm4 16 12-12q1.5-1.5 3 0l1 1q1.5 1.5 0 3L8 20l-5 1zM14 6l4 4',
  play: 'M6 4v16l14-8z',
  plus: 'M5 12h14M12 5v14',
  right: 'm9 6 6 6-6 6',
  search: 'M17 10.5a6.9 6.9 0 1 1-13.8 0 6.9 6.9 0 0 1 13.8 0M15.2 15.2 21 21',
  shield: 'M12 2 4 5v6c0 5 3 9 8 11 5-2 8-6 8-11V5zM9 12l2 2 4-4',
  sidebar: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M9 4v16',
  sort: 'm8 9 4-4 4 4m-8 6 4 4 4-4',
  terminal: 'm4 6 6 6-6 6m9 0h7',
  text: 'M5 7V4h14v3M12 4v16M9 20h6',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  up: 'm6 15 6-6 6 6',
  x: 'M6 6l12 12M6 18 18 6',
}
export function Icon({ name, className }: { name: keyof typeof paths; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path d={paths[name]} fill={name === 'play' ? 'currentColor' : undefined} />
    </svg>
  )
}
