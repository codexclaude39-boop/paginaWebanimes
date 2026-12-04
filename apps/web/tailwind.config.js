/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#07060d', 900: '#0d0b18', 850: '#121024', 800: '#181530', 700: '#221e40', 600: '#2e2955' },
        sakura: { 400: '#f472b6', 500: '#ec4899', 600: '#db2777' },
        violet: { 400: '#a78bfa', 500: '#8b5cf6', 600: '#7c3aed' },
        flame: { 400: '#fb923c', 500: '#f97316' },
      },
      fontFamily: {
        display: ['"Segoe UI Black"', '"Arial Black"', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', '"Segoe UI"', 'Roboto', 'system-ui', 'sans-serif'],
        jp: ['"Noto Sans JP"', '"Hiragino Sans"', '"Yu Gothic"', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 24px -4px rgba(236,72,153,.55)',
        'glow-violet': '0 0 28px -6px rgba(139,92,246,.7)',
      },
      keyframes: {
        flicker: { '0%,100%': { transform: 'scale(1) rotate(-2deg)', filter: 'brightness(1)' }, '50%': { transform: 'scale(1.08) rotate(2deg)', filter: 'brightness(1.25)' } },
        spinslow: { to: { transform: 'rotate(360deg)' } },
        shine: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        pop: { '0%': { transform: 'scale(.6)', opacity: 0 }, '60%': { transform: 'scale(1.1)', opacity: 1 }, '100%': { transform: 'scale(1)' } },
        shake: { '0%,100%': { transform: 'translateX(0)' }, '25%': { transform: 'translateX(-6px)' }, '75%': { transform: 'translateX(6px)' } },
      },
      animation: {
        flicker: 'flicker 1.6s ease-in-out infinite',
        spinslow: 'spinslow 6s linear infinite',
        shine: 'shine 3s linear infinite',
        pop: 'pop .4s ease-out both',
        shake: 'shake .35s ease-in-out 2',
      },
    },
  },
  plugins: [],
};
