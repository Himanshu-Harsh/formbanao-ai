import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        royal: "#C33E0B",
        navy: "#24231F",
        lavender: "#F7F6F2",
        slate2: "#66635E",
        border: "var(--line)",
        bordergrey: "#E7E5DF",
      },
      boxShadow: { soft: "0 2px 4px rgba(44,35,26,.035)" },
    },
  },
  plugins: [],
};
export default config;
