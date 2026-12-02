/**
 * Shared Tailwind Play CDN configuration across all aroclin pages.
 */
if (typeof tailwind !== "undefined") {
  tailwind.config = {
    theme: {
      extend: {
        colors: {
          tealbrand: "#0B4F6C",
          mint: "#F0F7FF"
        },
        fontFamily: {
          sans: ["Fraunces", "Georgia", "serif"],
          display: ["Fraunces", "Georgia", "serif"]
        }
      }
    }
  };
}
