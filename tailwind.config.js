/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // AST3R brand bible palette (Nov 2026). Legacy key names are kept so every
        // page picks up the new colours; `orange` is now the Forest Green accent.
        brand: {
          black:  '#171717', // Soft Black: body text
          white:  '#FBF6F2', // Warm Ivory: primary background
          cream:  '#F3ECE4', // Ivory, one step deeper: section backgrounds
          gray:   '#5C5C5C', // secondary text (passes 4.5:1 on ivory)
          light:  '#E0D6CB', // borders, rules
          orange: '#0B2812', // accent → Forest Green
          'orange-light': '#2E5A37',
          green:  '#0B2812', // Forest Green
          gold:   '#BDA372', // Champagne Gold: rules and accents only, never body text
          ivory:  '#FBF6F2',
        },
      },
      fontFamily: {
        serif:  ['var(--font-cormorant)', 'Georgia', 'serif'],
        sans:   ['var(--font-inter)', 'system-ui', 'sans-serif'],
      },
      animation: {
        'fade-up':   'fadeUp 0.6s ease forwards',
        'fade-in':   'fadeIn 0.4s ease forwards',
        'slide-in':  'slideIn 0.5s ease forwards',
        'shimmer':   'shimmer 1.5s infinite',
      },
      keyframes: {
        fadeUp:  { from: { opacity: 0, transform: 'translateY(20px)' }, to: { opacity: 1, transform: 'translateY(0)' } },
        fadeIn:  { from: { opacity: 0 }, to: { opacity: 1 } },
        slideIn: { from: { transform: 'translateX(-20px)', opacity: 0 }, to: { transform: 'translateX(0)', opacity: 1 } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
      },
    },
  },
  plugins: [],
};
