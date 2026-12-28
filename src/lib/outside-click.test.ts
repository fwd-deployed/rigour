import type { MouseEvent, PointerEvent } from "react";
import { expect, it } from "vitest";
import { isOutsideClick, trackOutsidePress } from "./outside-click";

const dialog = {
  dataset: {} as Record<string, string>,
  getBoundingClientRect: () => ({ left: 100, right: 200, top: 0, bottom: 50 }),
};

function at(clientX: number, target: unknown = dialog) {
  return {
    currentTarget: dialog,
    target,
    clientX,
    clientY: 10,
  } as unknown as PointerEvent<HTMLDialogElement> &
    MouseEvent<HTMLDialogElement>;
}

function closes(down: number, up: number, target?: unknown) {
  trackOutsidePress(at(down, target));
  return isOutsideClick(at(up, target));
}

it("closes only for a click that starts and ends on the backdrop", () => {
  expect(closes(20, 20)).toBe(true);
  expect(closes(150, 150)).toBe(false);
  expect(closes(150, 20)).toBe(false);
  expect(closes(20, 150)).toBe(false);
  // Clicks on the dialog's content, including keyboard-generated ones.
  expect(closes(0, 0, {})).toBe(false);
});
