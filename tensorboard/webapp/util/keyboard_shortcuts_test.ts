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
import {getTypingTarget, isShortcutKeyDown} from './keyboard_shortcuts';

describe('keyboard_shortcuts', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  describe('#isShortcutKeyDown', () => {
    it('accepts a plain key, with or without shift', () => {
      expect(
        isShortcutKeyDown(new KeyboardEvent('keydown', {key: 'x'}), document)
      ).toBeTrue();
      expect(
        isShortcutKeyDown(
          new KeyboardEvent('keydown', {key: '?', shiftKey: true}),
          document
        )
      ).toBeTrue();
    });

    const rejected: KeyboardEventInit[] = [
      {ctrlKey: true},
      {metaKey: true},
      {altKey: true},
      {repeat: true},
      {isComposing: true},
    ];
    for (const init of rejected) {
      it(`rejects a key with ${Object.keys(init)[0]}`, () => {
        const event = new KeyboardEvent('keydown', {key: 'x', ...init});
        expect(isShortcutKeyDown(event, document)).toBeFalse();
      });
    }

    it('rejects a key that was handled already', () => {
      const event = new KeyboardEvent('keydown', {key: 'x', cancelable: true});
      event.preventDefault();
      expect(isShortcutKeyDown(event, document)).toBeFalse();
    });

    it('rejects a key while a dialog is open', () => {
      container.setAttribute('role', 'dialog');
      expect(
        isShortcutKeyDown(new KeyboardEvent('keydown', {key: 'x'}), document)
      ).toBeFalse();
    });
  });

  describe('#getTypingTarget', () => {
    function typingTargetOf(el: HTMLElement): HTMLElement | null {
      let target: HTMLElement | null = null;
      document.addEventListener(
        'keydown',
        (event) => (target = getTypingTarget(event)),
        {once: true}
      );
      el.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'x', bubbles: true, composed: true})
      );
      return target;
    }

    it('finds a text field, also inside a shadow root', () => {
      const input = document.createElement('input');
      container.appendChild(input);
      expect(typingTargetOf(input)).toBe(input);

      const host = document.createElement('div');
      container.appendChild(host);
      const textarea = document.createElement('textarea');
      host.attachShadow({mode: 'open'}).appendChild(textarea);
      expect(typingTargetOf(textarea)).toBe(textarea);
    });

    it('ignores controls that take no text', () => {
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      const button = document.createElement('button');
      container.append(checkbox, button);

      expect(typingTargetOf(checkbox)).toBeNull();
      expect(typingTargetOf(button)).toBeNull();
    });
  });
});
