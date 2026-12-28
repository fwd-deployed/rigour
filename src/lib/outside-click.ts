import type { MouseEvent, PointerEvent } from "react";

// A modal dialog receives clicks on its ::backdrop as clicks on itself.
function isOutside(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const box = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  );
}

export function trackOutsidePress(event: PointerEvent<HTMLDialogElement>) {
  event.currentTarget.dataset.pressedOutside = String(isOutside(event));
}

// A drag that starts inside, such as a text selection, does not count.
export function isOutsideClick(event: MouseEvent<HTMLDialogElement>) {
  return (
    event.currentTarget.dataset.pressedOutside === "true" && isOutside(event)
  );
}
