import { flush } from "@elements/app";
import { focusElement, focusFirst, tabbables } from "@elements/ui/behaviors";

/**
 * Removes a row of a list and keeps focus near it. `button` is the pressed
 * button of the row, `list` is the selector of the element that holds the
 * rows, and `remove` takes the row out of the page's data. A removed button
 * cannot keep focus, so focus goes to the same button of the row now in its
 * place, or of the last row. With no row left it goes to the first control
 * beside the list. It runs in the browser.
 */
export function removeRowKeepingFocus(button: HTMLElement, list: string, remove: () => void): void {
  const rows = button.closest<HTMLElement>(list);
  const beside = rows?.parentElement ?? null;
  const label = button.getAttribute("aria-label") ?? "";
  const same = `button[aria-label="${label}"]`;
  const index = rows ? Array.from(rows.querySelectorAll(same)).indexOf(button) : 0;

  remove();
  flush();

  const left = rows?.isConnected ? Array.from(rows.querySelectorAll<HTMLElement>(same)) : [];

  if (left.length > 0) {
    focusElement(left[Math.min(index, left.length - 1)]);

    return;
  }

  if (beside?.isConnected) {
    focusFirst(tabbables(beside));
  }
}
