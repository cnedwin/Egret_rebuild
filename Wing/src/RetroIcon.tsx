// SPDX-License-Identifier: Apache-2.0
const paths: Record<string, string> = {
  layout: 'M3 4H21V20H3ZM3 9H21M9 9V20',
  rig: 'M10 6A3 3 0 1 0 4 6A3 3 0 1 0 10 6ZM20 18A3 3 0 1 0 14 18A3 3 0 1 0 20 18ZM9 4L18 15M6 9L14 19',
  shader: 'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3ZM3 12Q7.5 7 12 12T21 12M7 16.5Q9.5 14 12 16.5T17 16.5',
  source: 'M7 7L2 12L7 17M17 7L22 12L17 17M14 4L10 20',
  'popup-panel': 'M2 5H22V19H2ZM2 9H22M18 7H19M9 16H15',
  'scale9-btn': 'M8 7H16A5 5 0 1 1 16 17H8A5 5 0 1 1 8 7ZM10 12H14',
  label: 'M5 8V5H19V8M12 5V19M9 19H15',
  panel: 'M4 4H20V20H4ZM7 7H17V17H7Z',
  skin: 'M4 3H20V21H4ZM4 8H20M8 12H16V17H8Z',
  scroll: 'M4 3H15V21H4ZM7 7H12M7 11H12M7 15H12M20 4V20M18 7L20 4L22 7M18 17L20 20L22 17',
  list: 'M4 5H5M9 5H20M4 12H5M9 12H20M4 19H5M9 19H20',
  'hp-bar': 'M2 8H22V16H2ZM6 10V14M9 10V14M12 10V14',
  'currency-bar': 'M15 12A6 6 0 1 0 3 12A6 6 0 1 0 15 12ZM8 11H10V13H8ZM15 6A6 6 0 1 1 15 18',
  grid: 'M4 4H20V20H4ZM4 12H20M12 4V20',
  layers: 'M2 8L12 3L22 8L12 13ZM2 12L12 17L22 12M2 16L12 21L22 16',
  play: 'M6 4L20 12L6 20Z',
  stop: 'M5 5H19V19H5Z',
  undo: 'M9 5L4 10L9 15M5 10H15A5 5 0 0 1 20 15V18',
  redo: 'M15 5L20 10L15 15M19 10H9A5 5 0 0 0 4 15V18',
  save: 'M4 4H16L20 8V20H4ZM8 4V10H15V4M8 20V14H16V20',
  reload: 'M20 10A8 8 0 1 0 19 16M20 4V10H14',
  cursor: 'M5 3L19 12L12 13L9 20Z',
  search: 'M16 10A6 6 0 1 0 4 10A6 6 0 1 0 16 10ZM15 15L21 21'
};
export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name] || paths.layers} />
    </svg>
  );
}
