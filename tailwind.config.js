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
          50: "#edf4ec", 100: "#dcebe0", 200: "#bdd6c4", 300: "#9bbda9",
          400: "#729886", 500: "#477963", 600: "#285943", 700: "#214b39",
          800: "#1b3b2d", 900: "#142e23", 950: "#0b1e16",
        },
        slate: {
          50: "#f7f8f4", 100: "#edf0e9", 200: "#dce1d9", 300: "#c5cec3",
          400: "#68776d", 500: "#57665d", 600: "#49594f", 700: "#38483e",
          800: "#28382f", 900: "#1c2921", 950: "#111f18",
        },
      },
    },
  },
  plugins: [],
};
