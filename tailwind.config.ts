import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        royal: "#6655D9",
        navy: "#171A35",
        lavender: "#F3F4FA",
        slate2: "#555B73",
        bordergrey: "#E5E7F0",
      },
      boxShadow: { soft: "0 10px 30px rgba(23,26,53,.08)" },
    },
  },
  plugins: [],
};
export default config;
