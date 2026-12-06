/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class', '[data-theme="dark"]'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          400: '#6FA5FF',
          500: '#367CF7',
          600: '#2B63C7',
        },
        surface: {
          bg: '#060708',
          1: '#0D0F11',
          2: '#121417',
          border: '#1F2329',
        },
        text: {
          primary: '#F8FAFC',
          secondary: '#9CA3AF',
          disabled: '#6B7280',
        },
        semantic: {
          success: '#22C55E',
          warning: '#F59E0B',
          error: '#EF4444',
        },
      },
      boxShadow: {
        panel: '0 0 0 1px rgba(42, 52, 72, 0.35)',
      },
      borderRadius: {
        xl: '14px',
      },
    },
  },
  plugins: [],
};
