/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        monument: ['"Forum"', '"Cormorant Garamond"', 'Georgia', 'serif'],
        editorial: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['"DM Sans"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        obsidian: '#000000',
        plinth: '#080708',
        ivory: '#F4EFE6',
        vellum: '#EFE6D5',
        ink: '#171310',
        crimson: {
          DEFAULT: '#B91C3C',
          bright: '#DF3655',
          deep: '#681022',
        },
        verdigris: {
          DEFAULT: '#2F9E8F',
          bright: '#4CC3B3',
          deep: '#102D29',
        },
        gold: {
          DEFAULT: '#C6A15B',
          bright: '#E5C88B',
          dim: '#7A6234',
        },
      },
    },
  },
  plugins: [],
}
