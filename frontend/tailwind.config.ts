import type { Config } from "tailwindcss";

// Tailwind supplies small layout utilities; the visual language lives in app/globals.css (the approved RangDesk design system).
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        ac: "var(--ac)", tx: "var(--tx)", mu: "var(--mu)", bd: "var(--bd)", sf: "var(--sf)", sf2: "var(--sf2)", sf3: "var(--sf3)",
        ok: "var(--ok)", wa: "var(--wa)", dg: "var(--dg)", in: "var(--in)",
      },
    },
  },
  plugins: [],
};
export default config;
