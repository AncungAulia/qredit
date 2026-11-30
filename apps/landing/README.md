# apps/landing

The landing page at qredit.fun. Next.js (App Router, static), Tailwind 4 and Geist, light only. The design is
`Landing` in `design/qredit.pen` (desktop, tablet and phone).

```bash
bun run dev        # http://localhost:3100
bun run build
bun run test
```

`NEXT_PUBLIC_APP_URL` sets the web app the page links to (default `https://app.qredit.fun`).

## Motion

GSAP ScrollTrigger and Lenis, all switched off when the visitor prefers reduced motion:

| Where | What |
|---|---|
| Whole page | Lenis smooth scrolling; anchor links glide to their section |
| Hero | Glass coins move at different depths as the hero scrolls away; the headline fades |
| Hero carousel | A curved row of tiles drifts and speeds up with the scroll velocity |
| Statement | Letters turn from grey to black in reading order as the section scrolls |
| Sections | Content fades in with a small rise the first time it enters the viewport |
| Finale | The sky drifts slowly against the scroll |
| Scrollbar | The native bar is hidden (its gutter shows white beside the sky); a thin thumb floats over the page, shows while scrolling and can be dragged |

The carousel tiles in `public/tiles` are exported from `CarouselSource` in the design file; re-export them when a
tile changes.
