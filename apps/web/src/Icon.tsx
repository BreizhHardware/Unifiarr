// Line icons of the menu and of the toolbars, always next to a label.
const paths = {
  library: 'M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.5l3.8 1-3.6 14.5-3.8-1z',
  add: 'M12 5v14M5 12h14',
  discover: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
  collections: 'M4 8h16v12H4zM6 5h12M8 2h8',
  cleanup: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4',
  wanted: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v6M12 16.5v.5',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  indexers: 'M12 11v10M8 21h8M8.5 14.5a5 5 0 1 1 7 0M5.5 17.5a9 9 0 1 1 13 0',
  settings:
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  system: 'M3 5h18v11H3zM8 20h8M12 16v4',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  rss: 'M5 4a15 15 0 0 1 15 15M5 11a8 8 0 0 1 8 8M6 17a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20',
};

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
