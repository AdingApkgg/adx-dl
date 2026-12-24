"use client";

import { useEffect } from "react";
import { useReducedMotion } from "../motion";

// Delegate once for both inline and portaled controls. The ink is a pseudo
// element, so it cannot disturb a link's content, icon layout or hit target.
const targets = [
  "[data-button]",
  '[data-slot="tabs-trigger"]',
  '[data-slot="select-item"]',
  '[data-slot^="dropdown-menu-"][role^="menuitem"]',
  '[data-mobile-tabbar-root] :is(a,button)',
  'button[aria-pressed]',
].join(",");

export function TapRipple() {
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced) return;

    function start(event: PointerEvent | KeyboardEvent) {
      if (!(event.target instanceof Element)) return;
      const control = event.target.closest<HTMLElement>(targets);
      if (!control || control.matches(':disabled,[aria-disabled="true"],[data-disabled]')) return;
      const pointer = "clientX" in event;
      if (pointer ? event.button !== 0 || !event.isPrimary : event.repeat || !["Enter", " "].includes(event.key)) return;

      // Reading the rect after removing the old animation also restarts
      // repeated presses on the same control, without a timer or React state.
      control.removeAttribute("data-md2-ink");
      const box = control.getBoundingClientRect();
      const x = pointer ? event.clientX - box.left : box.width / 2;
      const y = pointer ? event.clientY - box.top : box.height / 2;
      control.style.setProperty("--ink-x", `${x}px`);
      control.style.setProperty("--ink-y", `${y}px`);
      control.setAttribute("data-md2-ink", "");
    }

    function clear(control: HTMLElement) {
      control.removeAttribute("data-md2-ink");
      control.style.removeProperty("--ink-x");
      control.style.removeProperty("--ink-y");
    }

    function finish(event: AnimationEvent) {
      if (event.animationName === "md2-ink" && event.target instanceof HTMLElement) clear(event.target);
    }

    document.addEventListener("pointerdown", start, true);
    document.addEventListener("keydown", start, true);
    document.addEventListener("animationend", finish);
    return () => {
      document.removeEventListener("pointerdown", start, true);
      document.removeEventListener("keydown", start, true);
      document.removeEventListener("animationend", finish);
      document.querySelectorAll<HTMLElement>("[data-md2-ink]").forEach(clear);
    };
  }, [reduced]);

  return null;
}
