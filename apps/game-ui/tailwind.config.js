/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Chakra Petch"', '"Be Vietnam Pro"', 'system-ui', 'sans-serif'],
        sans: ['"Chakra Petch"', '"Be Vietnam Pro"', '"Segoe UI"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Be Vietnam Pro"', 'Consolas', 'monospace'],
      },
      colors: {
        smoke: {
          950: '#12151b',
          900: '#171b22',
          850: '#1d222b',
          800: '#252b36',
          700: '#323a48',
        },
        cobalt: {
          950: '#0f1f4b',
          900: '#172554',
          800: '#1e3a8a',
          700: '#1d4ed8',
          600: '#2563eb',
          500: '#3b82f6',
          400: '#60a5fa',
        },
      },
      boxShadow: {
        cobalt: '0 0 28px rgba(29, 78, 216, 0.42)',
        'cobalt-strong': '0 0 42px rgba(37, 99, 235, 0.56)',
        panel: '0 22px 54px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
};
