import type { Config } from "tailwindcss";

import { AGORA_COLOR_TOKENS } from "./client/src/styles/agora-colors";

/**
 * Agora Design System colours as ag-* utilities: `bg-ag-surface-raised`,
 * `text-ag-kind-improvement-foreground`, `border-ag-zone-talk-border`. The
 * value is the CSS variable, so light and dark follow the .dark class.
 */
const agoraColors = Object.fromEntries(AGORA_COLOR_TOKENS.map((name) => [name, `var(--ag-${name})`]));

export default {
  darkMode: ["class"],
  content: ["./client/index.html", "./client/src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        /* Resolved through the design tokens so a colour theme can also
           swap the display face (Spray, Poster) — see index.css. */
        sans: ["var(--font-ui)"],
        serif: ["var(--font-display)"],
        display: ["var(--font-display)"],
        mono: ["var(--font-data)"],
        /* Agora's one family in four widths, whatever the theme:
           reading, titles and buttons, labels and chips, numbers and codes. */
        body: ["var(--ag-font-body)"],
        semi: ["var(--ag-font-semi)"],
        cond: ["var(--ag-font-cond)"],
        xcond: ["var(--ag-font-xcond)"],
        /* The same four roles, following the theme (Agora: the Sofia widths). */
        title: ["var(--font-heading)"],
        label: ["var(--font-label)"],
        number: ["var(--font-number)"],
      },
      // Every radius in the app derives from the one token, so the whole
      // interface rounds or squares together and nothing is left behind at an
      // old corner. Bare `rounded` is mapped too — without a DEFAULT it keeps
      // Tailwind's own 4px and quietly breaks the set.
      borderRadius: {
        xl: "calc(var(--radius) + 4px)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        DEFAULT: "calc(var(--radius) - 4px)",
        // Agora's fixed steps, for pieces drawn to the Figma scale:
        // rounded-ag-2 … rounded-ag-16, rounded-ag-full.
        "ag-2": "var(--ag-radius-2)",
        "ag-4": "var(--ag-radius-4)",
        "ag-6": "var(--ag-radius-6)",
        "ag-8": "var(--ag-radius-8)",
        "ag-12": "var(--ag-radius-12)",
        "ag-16": "var(--ag-radius-16)",
        "ag-full": "var(--ag-radius-full)",
      },
      colors: {
        ag: agoraColors,
        /* The strong action: the theme accent, or surface/inverse in Agora. */
        strong: { DEFAULT: "var(--action-strong)", fg: "var(--on-action-strong)" },
        /* ── Mazi named palette (design-system tokens) ── */
        paper: "var(--paper)",
        surface: "var(--surface)",
        sunken: "var(--sunken)",
        line: { DEFAULT: "var(--line)", strong: "var(--line-strong)" },
        ink: { DEFAULT: "var(--ink)", soft: "var(--ink-soft)", faint: "var(--ink-faint)" },
        kyanos: { DEFAULT: "var(--kyanos)", deep: "var(--kyanos-deep)", wash: "var(--kyanos-wash)" },
        accent2: "var(--accent-2)",
        yper: { DEFAULT: "var(--yper)", wash: "var(--yper-wash)" },
        kata: { DEFAULT: "var(--kata)", wash: "var(--kata-wash)" },
        apochi: { DEFAULT: "var(--apochi)", wash: "var(--apochi-wash)" },
        warn: { DEFAULT: "var(--warn)", wash: "var(--warn-wash)" },
        bronze: { DEFAULT: "var(--bronze)", deep: "var(--bronze-deep)", wash: "var(--bronze-wash)" },
        antip: { DEFAULT: "var(--antip)", deep: "var(--antip-deep)", wash: "var(--antip-wash)" },
        bc: {
          ground: "var(--bc-ground)", panel: "var(--bc-panel)", line: "var(--bc-line)",
          "ink": "var(--bc-ink)", "ink-soft": "var(--bc-ink-soft)",
          yper: "var(--bc-yper)", kata: "var(--bc-kata)", apochi: "var(--bc-apochi)", live: "var(--bc-live)",
        },
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      /* As the colour of words, the strong action must be readable on the page. */
      textColor: { primary: { DEFAULT: "var(--primary-text, hsl(var(--primary)))", foreground: "hsl(var(--primary-foreground))" } },
      keyframes: {
        "accordion-down": {
          from: {
            height: "0",
          },
          to: {
            height: "var(--radix-accordion-content-height)",
          },
        },
        "accordion-up": {
          from: {
            height: "var(--radix-accordion-content-height)",
          },
          to: {
            height: "0",
          },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
