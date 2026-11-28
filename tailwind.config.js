/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Warm near-black surfaces from the design tokens (lib/theme.ts).
        ink: {
          950: '#080807',
          900: '#0d0c0a',
          850: '#131210',
          800: '#181612',
          750: '#1e1b16',
          700: '#25211a',
          650: '#2b2419',
          600: '#2f2a21',
          500: '#3d362a'
        },
        // Logo gold, available directly for static accents.
        gold: {
          50: '#fdf6e3',
          100: '#f9e9bf',
          200: '#f2d68c',
          300: '#e8af4a',
          400: '#d99a33',
          500: '#c08427',
          600: '#9c6a20'
        },
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          soft: 'rgb(var(--accent) / 0.12)',
          hover: 'rgb(var(--accent) / 0.85)'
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
