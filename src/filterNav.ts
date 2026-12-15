import type { KeyboardEvent } from "react";

/** Arrow/Home/End keyboard navigation for tablist filter bars. */
export function handleTabListKeyDown(event: KeyboardEvent<HTMLElement>) {
  const { key } = event;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
  const container = event.currentTarget;
  const tabs = Array.from(
    container.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled]), button[aria-pressed]:not([disabled])')
  );
  if (tabs.length === 0) return;
  const target = (event.target as Element | null)?.closest<HTMLElement>('[role="tab"], button[aria-pressed]');
  const currentIndex = target ? tabs.indexOf(target) : -1;
  if (currentIndex < 0) return;
  let nextIndex = currentIndex;
  if (key === "ArrowRight" || key === "ArrowDown") nextIndex = (currentIndex + 1) % tabs.length;
  else if (key === "ArrowLeft" || key === "ArrowUp") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
  else if (key === "Home") nextIndex = 0;
  else if (key === "End") nextIndex = tabs.length - 1;
  event.preventDefault();
  const next = tabs[nextIndex];
  next.focus();
  next.click();
}


/** Arrow/Home/End keyboard navigation for role="radiogroup" controls. */
export function handleRadioGroupKeyDown(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const { key } = event;
  if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
  const container = event.currentTarget;
  const radios = Array.from(container.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])'));
  if (radios.length === 0) return;
  const target = (event.target as Element | null)?.closest<HTMLElement>('[role="radio"]');
  const index = target ? radios.indexOf(target) : -1;
  if (index < 0) return;
  let next = index;
  if (key === "ArrowRight" || key === "ArrowDown") next = (index + 1) % radios.length;
  else if (key === "ArrowLeft" || key === "ArrowUp") next = (index - 1 + radios.length) % radios.length;
  else if (key === "Home") next = 0;
  else if (key === "End") next = radios.length - 1;
  event.preventDefault();
  radios[next].focus();
  radios[next].click();
}
