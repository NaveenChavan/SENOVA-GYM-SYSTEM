const ui = (token) => ({ opacityValue }) => opacityValue === undefined
  ? `var(--ui-${token})`
  : `color-mix(in srgb, var(--ui-${token}) calc(${opacityValue} * 100%), transparent)`;

const accent = ui("accent");
const border = ui("border");
const canvas = ui("canvas");
const danger = ui("danger");
const ink = ui("ink");
const muted = ui("muted");
const selected = ui("selected");
const surface = ui("surface");

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "sans-serif"] },
      borderRadius: { lg: "var(--ui-control-radius)", xl: "var(--ui-card-radius)", "2xl": "var(--ui-card-radius)", "3xl": "var(--ui-card-radius)" },
      colors: {
        white: surface,
        blue: { 50: selected, 100: border, 200: border, 300: accent, 400: accent, 500: accent, 600: accent, 700: accent, 800: accent, 900: accent },
        slate: { 50: canvas, 100: canvas, 200: border, 300: border, 400: muted, 500: muted, 600: muted, 700: ink, 800: ink, 900: ink, 950: ink },
        rose: { 50: canvas, 100: canvas, 200: border, 300: danger, 400: danger, 500: danger, 600: danger, 700: danger, 800: danger },
        amber: { 50: canvas, 100: canvas, 200: border, 300: border, 400: ui("warn"), 500: ui("warn"), 600: ui("warn"), 700: ui("warn"), 800: ui("warn") },
        emerald: { 50: selected, 100: selected, 200: border, 300: accent, 400: accent, 500: accent, 600: ui("ok"), 700: ui("ok"), 800: ui("ok"), 900: ui("ok") },
      },
    },
  },
  plugins: [],
};
