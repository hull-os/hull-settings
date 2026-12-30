// The outside services' marks on the Usage page, one colour: drawn in the text colour (currentColor) at the text's
// size (1em), so every theme shows them like the rest of the page. Not the owner's brand (that lives in @chris/brand).
// Claude: the spark from VS Code's codicons (MIT). Supabase: its bolt, as Simple Icons draws it (CC0). Groq: its "g",
// as Lobe Icons draws it in one colour (MIT, github.com/lobehub/lobe-icons src/Groq/components/Mono.tsx). Gemini: its
// sparkle, as Simple Icons draws it (CC0, icons/googlegemini.svg).
import type { ReactNode, SVGProps } from "react";

const mark = (viewBox: string, d: string, label: string) =>
  function Logo(props: SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox={viewBox} fill="currentColor" role="img" aria-label={label} className="inline-block size-[1em] shrink-0" {...props}>
        <path d={d} />
      </svg>
    );
  };

export const ClaudeLogo = mark(
  "0 0 16 16",
  "M7.09 14.3L7.29 13.43L7.51 12.31L7.69 11.41L7.86 10.3L7.96 9.93V9.90L7.88 9.91L7.04 11.07L5.77 12.79L4.76 13.85L4.52 13.95L4.10 13.74L4.14 13.35L4.38 13.01L5.77 11.23L6.61 10.12L7.16 9.48V9.40H7.12L3.42 11.82L2.76 11.9L2.47 11.63L2.51 11.2L2.65 11.06L3.76 10.29L6.52 8.74L6.56 8.60L6.52 8.53H6.38L5.92 8.50L4.35 8.46L2.99 8.40L1.66 8.33L1.32 8.26L1.01 7.84L1.04 7.63L1.32 7.45L1.73 7.48L2.61 7.55L3.94 7.63L4.91 7.69L6.34 7.84H6.56L6.59 7.74L6.52 7.68L6.46 7.62L5.07 6.70L3.59 5.72L2.81 5.15L2.39 4.86L2.18 4.59L2.10 4.00L2.48 3.58L3.00 3.62L3.13 3.65L3.65 4.06L4.76 4.91L6.22 5.99L6.43 6.16L6.53 6.10V6.06L6.43 5.91L5.65 4.48L4.81 3.02L4.43 2.42L4.33 2.06C4.29 1.93 4.27 1.79 4.27 1.64L4.70 1.05L4.94 0.97L5.53 1.05L5.77 1.26L6.13 2.09L6.70 3.39L7.61 5.15L7.88 5.68L8.02 6.16L8.08 6.31H8.18V6.23L8.25 5.22L8.39 4.00L8.53 2.43L8.57 1.98L8.79 1.45L9.22 1.17L9.56 1.32L9.84 1.73L9.80 1.98L9.65 3.06L9.31 4.75L9.10 5.90H9.23L9.37 5.75L9.94 4.99L10.91 3.79L11.33 3.31L11.83 2.78L12.15 2.53H12.75L13.18 3.19L12.98 3.88L12.36 4.66L11.84 5.32L11.1 6.31L10.65 7.11L10.69 7.17H10.79L12.46 6.81L13.37 6.66L14.43 6.48L14.92 6.70L14.98 6.92L14.78 7.40L13.63 7.68L12.29 7.95L10.29 8.43H10.26L10.29 8.49L11.19 8.57L11.58 8.60H12.53L14.29 8.73L14.75 9.04L15.02 9.40L14.98 9.69L14.27 10.05L13.32 9.82L11.08 9.29L10.32 9.11H10.21V9.17L10.85 9.80L12.01 10.86L13.48 12.22L13.55 12.56L13.37 12.84L13.17 12.81L11.88 11.83L11.38 11.4L10.26 10.46H10.19V10.56L10.44 10.94L11.81 13L11.88 13.63L11.78 13.83L11.42 13.96L11.04 13.89L10.23 12.77L9.40 11.5L8.73 10.37L8.66 10.43L8.25 14.66L8.07 14.87L7.65 15.04L7.30 14.77L7.10 14.34L7.09 14.3Z",
  "Claude",
);

export const SupabaseLogo = mark(
  "0 0 24 24",
  "M11.9 1.036c-.015-.986-1.26-1.41-1.874-.637L.764 12.05C-.33 13.427.65 15.455 2.409 15.455h9.579l.113 7.51c.014.985 1.259 1.408 1.873.636l9.262-11.653c1.093-1.375.113-3.403-1.645-3.403h-9.642z",
  "Supabase",
);

export const GroqLogo = mark(
  "0 0 24 24",
  "M12.036 2c-3.853-.035-7 3-7.036 6.781-.035 3.782 3.055 6.872 6.908 6.907h2.42v-2.566h-2.292c-2.407.028-4.38-1.866-4.408-4.23-.029-2.362 1.901-4.298 4.308-4.326h.1c2.407 0 4.358 1.915 4.365 4.278v6.305c0 2.342-1.944 4.25-4.323 4.279a4.375 4.375 0 01-3.033-1.252l-1.851 1.818A7 7 0 0012.029 22h.092c3.803-.056 6.858-3.083 6.879-6.816v-6.5C18.907 4.963 15.817 2 12.036 2z",
  "Groq",
);

export const GeminiLogo = mark("0 0 24 24", "M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81", "Gemini");

/** A section title with the service's mark before it. */
export function Titled({ logo: Logo, children }: { logo: typeof ClaudeLogo; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Logo />
      {children}
    </span>
  );
}
