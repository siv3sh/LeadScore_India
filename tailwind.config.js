/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#14213D',
        page: '#F2F5FA',
        line: '#E0E7F1',
        soft: { DEFAULT: '#E9EEF6', dark: '#DCE4F0' },
        // Dark enough for white text, close enough to be read as WhatsApp.
        chat: { DEFAULT: '#0E7A41', dark: '#0A6034', light: '#E3F5EA' },
      },
      // Tinted with ink, never plain black.
      boxShadow: {
        sm: '0 1px 2px rgb(20 33 61 / .1)',
        card: '0 0 0 1px rgb(20 33 61 / .06), 0 2px 8px rgb(20 33 61 / .06)',
        float: '0 12px 40px rgb(11 26 51 / .2), 0 0 0 1px rgb(20 33 61 / .08)',
      },
      fontFamily: {
        sans: [
          '"Anek Rupee"', '"Anek Latin Variable"', '"Anek Malayalam Variable"', '"Anek Devanagari Variable"',
          '"Anek Fallback"', 'system-ui', 'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
