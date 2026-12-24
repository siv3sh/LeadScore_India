/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#14213D',
        page: '#F1F4F9',
        line: '#D3DBE7',
        // Dark enough for white text, close enough to be read as WhatsApp.
        chat: { DEFAULT: '#0E7A41', dark: '#0A6034', light: '#E3F5EA' },
      },
      fontFamily: {
        sans: [
          '"Anek Latin Variable"', '"Anek Malayalam Variable"', '"Anek Devanagari Variable"',
          'system-ui', 'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
