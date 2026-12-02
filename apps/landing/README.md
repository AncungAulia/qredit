# apps/landing

The landing page at qredit.fun. Next.js (App Router, static), Tailwind 4 and Geist, light only. The design is
`Landing` in `design/qredit.pen` (desktop, tablet and phone). Any unknown address shows `app/not-found.tsx`
(`Landing · Page not found` in the design): one screen on the hero sky, with no intro and no motion.

```bash
bun run dev        # http://localhost:3100 (dev mode: animations can stutter here)
bun run build
bun run preview    # production build on http://localhost:3101, beside dev (own .next-preview folder)
bun run test
```

`NEXT_PUBLIC_APP_URL` sets the web app the page links to (default `https://app.qredit.fun`).

## Motion

GSAP ScrollTrigger and Lenis, all switched off when the visitor prefers reduced motion:

| Where | What |
|---|---|
| Intro | After the Evensix loader, with the Corner Q only: a clock wipe reveals it from the lower side of its slit round clockwise to the upper side (two half-box windows that turn about the centre while their content turns back, so only transforms change) as it turns in from 60 degrees; it holds, then leaves by the same entrance played backward (no fades); then the cover lifts with a curved lower edge while the hero builds. Transforms and opacity only. It plays on every load of the home page and cannot be skipped; every load starts at the hero (no scroll restore, a "#…" is dropped). Reduced motion: the Q holds still, then the cover fades (`Intro.tsx`, `lib/intro.ts`) |
| Hero | Builds as the cover lifts: the sky settles from a slight zoom, headline words rise, text and buttons follow (the nav is simply there), coins come in from depth, the carousel rises last |
| Nav | One fixed bar that changes shape (as on the FindIT site): clear and full width at the top; after 20 px of scroll it draws in from both sides into the glass pill of `NavStates` (400 ms), and settles back at the top slower and as one (500 ms ease-in-out for shape, glass and colour). Only the shape moves; the glass is its own layer that fades in, and the content keeps its size |
| Whole page | Lenis smooth scrolling; in-page links glide to their section and leave no "#…" in the address |
| Hero | Glass coins move at different depths as the hero scrolls away; the headline fades |
| Hero carousel | A curved row of tiles drifts and speeds up with the scroll velocity. The tile under the mouse tilts up to 12 degrees, with the side under the cursor pushed in, and comes forward. Mouse and trackpad only (`lib/carousel.ts`) |
| Statement | Letters turn from grey to black in reading order as the section scrolls |
| Headings | Words slide up from behind a mask one by one, then the text below slides up and fades in (`RevealText`, `MaskedWords`); it reverses when scrolling back above |
| Step images | Open with the scroll from a smaller rounded window while the picture settles from a slight zoom (`ClipReveal`, clip-path, scrubbed) |
| Cards and panels | Fade in with a small rise the first time they enter the viewport (`Reveal`) |
| Finale | The sky drifts slowly against the scroll |
| Scrollbar | The native bar is hidden (its gutter shows white beside the sky); a thin thumb floats over the page, shows while scrolling and can be dragged |

The carousel tiles in `public/tiles` are exported from `CarouselSource` in the design file; re-export them when a
tile changes.
