/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Russo One"', '"Chakra Petch"', 'system-ui', 'sans-serif'],
        sans: ['"Chakra Petch"', '"Segoe UI"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'Consolas', 'monospace'],
      },
      colors: {
        wave: {
          950: '#040812',
          900: '#071124',
          850: '#0a1830',
          800: '#0d2142',
          primary: '#0ea5e9',
          bright: '#38bdf8',
          deep: '#0284c7',
        },
      },
      boxShadow: {
        glow: '0 0 36px rgba(14, 165, 233, 0.28)',
        'glow-strong': '0 0 50px rgba(56, 189, 248, 0.42)',
        panel: '0 24px 64px rgba(2, 6, 23, 0.65)',
      },
    },
  },
  plugins: [],
};
