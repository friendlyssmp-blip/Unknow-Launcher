/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Night surfaces from the design tokens (lib/theme.ts).
        ink: {
          950: '#0a0712',
          900: '#120d1f',
          850: '#150f26',
          800: '#1a1330',
          750: '#211840',
          700: '#2a1e52',
          650: '#2e2259',
          600: '#342765',
          500: '#433580'
        },
        // Secondary text on the night surfaces: every step used for text is
        // at least 4.5:1 against ink-900 and ink-800.
        neutral: {
          50: '#f4f0ff',
          100: '#e8e1f7',
          200: '#d5c9ee',
          300: '#c0b3e0',
          400: '#b8abd9',
          500: '#9c90b8',
          600: '#8a7ea6',
          700: '#8a7ea6',
          800: '#5a5073',
          900: '#3a3150',
          950: '#241d33'
        },
        // Violet identity, available directly for static accents.
        violet: {
          50: '#f4f0ff',
          100: '#e6ddff',
          200: '#cdbcfd',
          300: '#a78bfa',
          400: '#8b5cf6',
          500: '#7c3aed',
          600: '#6d28d9',
          700: '#5b21b6'
        },
        magenta: {
          300: '#f0abfc',
          400: '#e879f9',
          500: '#d946ef',
          600: '#c026d3'
        },
        // Old token name kept as an alias so any leftover class stays violet.
        gold: {
          50: '#f4f0ff',
          100: '#e6ddff',
          200: '#cdbcfd',
          300: '#a78bfa',
          400: '#8b5cf6',
          500: '#7c3aed',
          600: '#6d28d9'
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
