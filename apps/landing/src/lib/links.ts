/**
 * Links that leave the landing (the app, GitHub, the QoreChain docs) open in a new tab, so the landing stays open
 * behind them; in-page links ("#how") stay in the tab.
 */
export function linkTarget(href: string | undefined) {
  return href && /^https?:\/\//.test(href) ? { target: "_blank", rel: "noopener noreferrer" } : {};
}
