/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./frontend/index.html",
    "./frontend/src/**/*.{js,ts,jsx,tsx}",
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        blue: {
          50: "#edf5f1", 100: "#dcece4", 200: "#baddce", 300: "#9ac8b7",
          400: "#659986", 500: "#367a66", 600: "#155e49", 700: "#104d3c",
          800: "#103d31", 900: "#0d3027", 950: "#09221b",
        },
        slate: {
          50: "#f7f8f9", 100: "#f2f3f4", 200: "#dce0e3", 300: "#c4cbd0",
          400: "#68747d", 500: "#56616a", 600: "#47525b", 700: "#364148",
          800: "#252e34", 900: "#171b1d", 950: "#111416",
        },
      },
    },
  },
  plugins: [],
};
