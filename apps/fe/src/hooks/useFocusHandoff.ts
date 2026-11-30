import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Moves the keyboard focus to `target()` when an element that has it leaves the page; without this the focus falls
 * back to the body. Put the returned ref on that element. Focus that is anywhere else is never moved. The component
 * that calls this must stay on the page and render again when the element leaves.
 */
export function useFocusHandoff(target: () => HTMLElement | null) {
  const lost = useRef(false);
  useLayoutEffect(() => {
    if (!lost.current) return;
    lost.current = false;
    target()?.focus();
  });
  return useCallback((element: HTMLElement | null) => {
    // React runs this clean-up just before it removes the element, so the focus can still be read.
    return () => {
      lost.current = element !== null && element === document.activeElement;
    };
  }, []);
}
