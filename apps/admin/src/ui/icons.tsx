// Drawn for Wiblet on a 16 px square with one line weight. An icon never stands alone without words or a label.
const PATHS = {
  home: 'M2.5 7 8 2.5 13.5 7v6.5h-4v-4h-3v4h-4z', page: 'M4 2h5.5L12.5 5v9H4zM9.5 2v3h3', entries: 'M2.5 5.5 8 2.5l5.5 3L8 8.5zM2.5 8.5 8 11.5l5.5-3M2.5 11.2 8 14l5.5-2.8',
  person: 'M8 8a2.8 2.8 0 1 0 0-5.6A2.8 2.8 0 0 0 8 8zM2.8 14c.5-2.7 2.5-4.2 5.2-4.2s4.7 1.5 5.2 4.2', picture: 'M2.5 3h11v10h-11zM2.5 11l3.3-3.3 2.7 2.7 2-2 3 3M10.3 6.2h.1',
  people: 'M6 7.6a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8zM1.8 13.4c.4-2.4 2-3.7 4.2-3.7s3.8 1.3 4.2 3.7M10.6 3.1a2.3 2.3 0 0 1 0 4.3M12 9.9c1.2.5 2 1.7 2.2 3.5',
  menu: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h6.5', design: 'M8 2.5a5.5 5.5 0 1 0 0 11c1.5 0 1.3-1.2.9-1.9-.5-.9.1-1.9 1.2-1.9h1.6c1 0 1.8-.8 1.8-1.9C13.5 4.8 11 2.5 8 2.5zM5.2 7h.1M7.5 5h.1M10.4 5.7h.1',
  publish: 'M8 10.5v-8M5 5.3l3-2.8 3 2.8M2.5 9.5v4h11v-4', history: 'M8 13.8A5.8 5.8 0 1 0 8 2.2a5.8 5.8 0 0 0 0 11.6zM8 5v3.2l2 1.3', settings: 'M2.5 5h6M11.5 5h2M10 3.3v3.4M2.5 11h2M7.5 11h6M6 9.3v3.4',
  details: 'M8 13.8A5.8 5.8 0 1 0 8 2.2a5.8 5.8 0 0 0 0 11.6zM8 7.5v3.3M8 5.2h.1', key: 'M10.2 8.8a3.3 3.3 0 1 0-3.1-2.2L2.5 11.2v2.3h3v-1.8h1.8V9.9l1.5-1.4M11 5h.1', agent: 'M5.5 2.5v3M10.5 2.5v3M4 5.5h8V8a4 4 0 0 1-8 0zM8 12v2', structure: 'M2.5 2.5H7V7H2.5zM9 2.5h4.5V7H9zM2.5 9H7v4.5H2.5zM9 9h4.5v4.5H9z',
  installation: 'M2.5 5 8 2.3 13.5 5v6L8 13.7 2.5 11zM2.5 5 8 7.7 13.5 5M8 7.7v6', find: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.3 10.3l3.2 3.2', add: 'M8 3v10M3 8h10', more: 'M3.5 8h.1M8 8h.1M12.5 8h.1', close: 'm4 4 8 8M12 4l-8 8',
  caution: 'M8 2.5 14 13H2zM8 6.5v3M8 11.2h.1', tick: 'm3.5 8.5 3 3 6-7', open: 'M6.5 3H3v10h10V9.5M9 3h4v4M13 3 7.5 8.5', phone: 'M5 2h6v12H5zM7.5 12h1', desktop: 'M2 3h12v8H2zM6 13.5h4M8 11v2.5', grip: 'M6 4h.1M10 4h.1M6 8h.1M10 8h.1M6 12h.1M10 12h.1', calendar: 'M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2v3M10.5 2v3',
  text: 'M3.5 5V3h9v2M8 3v10M6.2 13h3.6', lines: 'M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h6', link: 'M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-1 1M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l1-1',
  edit: 'M3 13l.6-2.8L10.8 3a1.4 1.4 0 0 1 2.2 2.2l-7.2 7.2zM9.6 4.2l2.2 2.2', full: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10', previous: 'M10 3 5 8l5 5', next: 'm6 3 5 5-5 5', down: 'm4 6 4 4 4-4',
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => <svg className="wb-icon" viewBox="0 0 16 16" aria-hidden="true"><path d={PATHS[name]} /></svg>;
export const CalendarIcon = () => <Icon name="calendar" />;
export const PreviousIcon = () => <Icon name="previous" />;
export const NextIcon = () => <Icon name="next" />;
