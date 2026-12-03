import type { Config } from 'tailwindcss';
import colors from 'tailwindcss/colors';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        mono:  ['JetBrains Mono', 'Fira Code', 'monospace'],
        sans:  ['Inter', 'system-ui', 'sans-serif'],
      },
      opacity: {
        8:  '0.08',
        14: '0.14',
      },
      colors: {
        // Space-separated RGB variables enable full Tailwind v3 opacity modifier support (/10, /20, etc.)
        surface: {
          DEFAULT: 'rgb(var(--surface-0-rgb) / <alpha-value>)',
          0:       'rgb(var(--surface-0-rgb) / <alpha-value>)',
          1:       'rgb(var(--surface-1-rgb) / <alpha-value>)',
          2:       'rgb(var(--surface-2-rgb) / <alpha-value>)',
          3:       'rgb(var(--surface-3-rgb) / <alpha-value>)',
          4:       'rgb(var(--surface-4-rgb) / <alpha-value>)',
        },
        // Brand tokens alongside Tailwind's built-in violet-50..950 scale
        violet: {
          ...colors.violet,
          DEFAULT: 'rgb(var(--violet-rgb) / <alpha-value>)',
          light:   'rgb(var(--violet-light-rgb) / <alpha-value>)',
          dim:     'var(--violet-dim)',
        },
        // Typing states — switch between light/dark text and error colours
        correct:   'rgb(var(--correct-rgb) / <alpha-value>)',
        incorrect: 'rgb(var(--incorrect-rgb) / <alpha-value>)',
        untyped:   'rgb(var(--untyped-rgb) / <alpha-value>)',
        caret:     'rgb(var(--caret-color-rgb) / <alpha-value>)',
        // Status (static — no theme difference needed)
        success:   '#34d399',
        warning:   '#fbbf24',
        error:     '#f87171',
        muted:     '#6b7280',
      },
      animation: {
        'blink':        'blink 1.1s ease-in-out infinite',
        'slide-up':     'slideUp 0.3s ease-out',
        'fade-in':      'fadeIn 0.2s ease-out',
        'scale-in':     'scaleIn 0.15s ease-out',
        'pulse-glow':   'pulseGlow 2s ease-in-out infinite',
      },
      keyframes: {
        blink: {
          '0%, 100%': { opacity: '1' },
          '50%':      { opacity: '0' },
        },
        slideUp: {
          from: { transform: 'translateY(8px)', opacity: '0' },
          to:   { transform: 'translateY(0)',    opacity: '1' },
        },
        fadeIn: {
          from: { opacity: '0' },
          to:   { opacity: '1' },
        },
        scaleIn: {
          from: { transform: 'scale(0.95)', opacity: '0' },
          to:   { transform: 'scale(1)',    opacity: '1' },
        },
        pulseGlow: {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(167, 139, 250, 0)' },
          '50%':      { boxShadow: '0 0 20px 4px rgba(167, 139, 250, 0.25)' },
        },
      },
      boxShadow: {
        'tactile':     '0 4px 12px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.05)',
        'glass':       '0 8px 32px rgba(0,0,0,0.18)',
        'purple-glow': '0 4px 20px rgba(0, 102, 204, 0.25)',
        // Premium card shadows
        'card':       '0 1px 3px rgba(0,0,0,0.15), 0 1px 2px rgba(0,0,0,0.1)',
        'card-hover': '0 4px 12px rgba(0,0,0,0.2), 0 2px 4px rgba(0,0,0,0.15)',
        'card-inset': 'inset 0 1px 0 rgba(255,255,255,0.06)',
      },
      backdropBlur: {
        xs: '2px',
      },
    },
  },
  plugins: [],
};

export default config;
