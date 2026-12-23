/* Copyright 2026 The TensorFlow Authors. All Rights Reserved.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
==============================================================================*/

/** Elements that keep shortcuts from acting on the page behind them. */
const BLOCKING_OVERLAY_SELECTOR =
  '.cdk-overlay-backdrop, [role="dialog"], [role="alertdialog"], .mat-mdc-menu-panel, .color-picker.open';

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

function isEditableElement(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(target.type.toLowerCase());
  }
  const tagName = target.tagName;
  return (
    tagName === 'TEXTAREA' || tagName === 'SELECT' || target.isContentEditable
  );
}

/**
 * Whether a key press may trigger a shortcut that is a plain key. It may not
 * when it is a browser or system shortcut, is held down, was handled already,
 * or happens behind a dialog or a menu.
 */
export function isShortcutKeyDown(
  event: KeyboardEvent,
  document: Document
): boolean {
  return (
    !event.defaultPrevented &&
    !event.repeat &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.isComposing &&
    !document.querySelector(BLOCKING_OVERLAY_SELECTOR)
  );
}

/** The element that receives the text the user types, if there is one. */
export function getTypingTarget(event: KeyboardEvent): HTMLElement | null {
  // Looks inside shadow roots, where `target` would be the host.
  const target = event.composedPath()[0] ?? event.target;
  return isEditableElement(target) ? target : null;
}

/** Whether an element is shown, unlike the dashboard of an inactive plugin. */
export function isElementShown(element: HTMLElement): boolean {
  if (!element.isConnected) return false;
  const {display, visibility} = getComputedStyle(element);
  return display !== 'none' && visibility !== 'hidden';
}
