/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Night surfaces. These are CSS variables published by applyTheme()
        // (lib/theme.ts), not fixed hex values: the Background colour setting
        // re-tints the window and every panel through the same ramp. The
        // fallback in each var() is the Midnight preset, used before the tokens
        // are published. The channel triples keep `bg-ink-800/60` working.
        ink: {
          950: 'rgb(var(--surface-950-rgb, 4 6 13) / <alpha-value>)',
          900: 'rgb(var(--surface-900-rgb, 10 16 32) / <alpha-value>)',
          850: 'rgb(var(--surface-850-rgb, 13 21 39) / <alpha-value>)',
          800: 'rgb(var(--surface-800-rgb, 16 26 51) / <alpha-value>)',
          750: 'rgb(var(--surface-750-rgb, 22 34 63) / <alpha-value>)',
          700: 'rgb(var(--surface-700-rgb, 29 44 78) / <alpha-value>)',
          650: 'rgb(var(--surface-650-rgb, 32 52 90) / <alpha-value>)',
          600: 'rgb(var(--surface-600-rgb, 36 56 96) / <alpha-value>)',
          500: 'rgb(var(--surface-500-rgb, 46 69 115) / <alpha-value>)'
        },
        // Secondary text on the night surfaces: every step used for text is
        // at least 4.5:1 against ink-900 and ink-800.
        neutral: {
          50: '#EAF0FF',
          100: '#DCE6FF',
          200: '#C9D7F5',
          300: '#B7C8EA',
          400: '#9FB0D6',
          500: '#8FA2C4',
          600: '#7C8CB0',
          700: '#667496',
          800: '#4E5A78',
          900: '#36405A',
          950: '#232B3D'
        },
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          soft: 'rgb(var(--accent) / 0.12)',
          hover: 'rgb(var(--accent-hover) / <alpha-value>)',
          active: 'rgb(var(--accent-active) / <alpha-value>)',
          secondary: 'rgb(var(--accent-2) / <alpha-value>)',
          fuchsia: 'rgb(var(--accent-3) / <alpha-value>)'
        },
        brand: {
          from: 'rgb(var(--accent-active) / <alpha-value>)',
          via: 'rgb(var(--accent) / <alpha-value>)',
          to: 'rgb(var(--accent-2) / <alpha-value>)'
        }
      },
      borderRadius: { xl2: '14px', '3xl': '22px' },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        display: [
          'Bahnschrift',
          'Segoe UI Variable Display',
          'Inter',
          'Segoe UI',
          'system-ui',
          'sans-serif'
        ]
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' }
        },
        shimmer: { '100%': { transform: 'translateX(100%)' } }
      },
      animation: {
        'fade-in': 'fade-in 160ms ease-out',
        'slide-up': 'slide-up 200ms ease-out'
      }
    }
  },
  plugins: []
}
