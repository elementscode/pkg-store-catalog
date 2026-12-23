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

/**
 * Moves a row of a list up or down and keeps focus in the row. `button` is
 * the pressed arrow and `move` moves the row in the page's data. An arrow
 * that brought its row to an end of the list is disabled, and a browser
 * takes focus away from a button that becomes disabled, so focus goes to
 * the row's other arrow. The page is not scrolled. It runs in the browser.
 */
export async function moveRowKeepingFocus(button: HTMLElement, move: () => void | Promise<void>): Promise<void> {
  // A move that is saved on the server answers later, so it is waited for.
  await move();
  flush();

  if (!button.isConnected) {
    return;
  }

  if (!(button as HTMLButtonElement).disabled) {
    button.focus({ preventScroll: true });

    return;
  }

  const arrows = button.parentElement?.querySelectorAll<HTMLButtonElement>('button[aria-label^="Move "]') ?? [];
  const other = Array.from(arrows).find((arrow) => arrow !== button && !arrow.disabled);

  other?.focus({ preventScroll: true });
}
