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
import {OverlayContainer} from '@angular/cdk/overlay';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatButtonModule} from '@angular/material/button';
import {MatDialogModule} from '@angular/material/dialog';
import {By} from '@angular/platform-browser';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {MatIconTestingModule} from '../testing/mat_icon_module';
import {ShortcutsButtonComponent} from './shortcuts_button_component';
import {ShortcutsDialogComponent} from './shortcuts_dialog_component';

describe('header shortcuts help', () => {
  let fixture: ComponentFixture<ShortcutsButtonComponent>;
  let overlay: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        MatButtonModule,
        MatDialogModule,
        MatIconTestingModule,
        NoopAnimationsModule,
      ],
      declarations: [ShortcutsButtonComponent, ShortcutsDialogComponent],
    }).compileComponents();
    overlay = TestBed.inject(OverlayContainer).getContainerElement();
    fixture = TestBed.createComponent(ShortcutsButtonComponent);
    fixture.detectChanges();
  });

  function press(key: string, target: EventTarget = document) {
    target.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
    fixture.detectChanges();
  }

  function getDialogs() {
    return overlay.querySelectorAll('shortcuts-dialog');
  }

  it('opens from the button and links to the documentation', async () => {
    fixture.debugElement.query(By.css('button')).nativeElement.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(getDialogs().length).toBe(1);
    expect(overlay.textContent).toContain('Show or hide the runs sidebar');
    expect(
      overlay.querySelector<HTMLAnchorElement>('a.readme')!.href
    ).toContain('README.md');
  });

  it('opens once with the ? key', () => {
    press('?');
    press('?');

    expect(getDialogs().length).toBe(1);
  });

  it('does not open while typing', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      press('?', input);
      expect(getDialogs().length).toBe(0);
    } finally {
      input.remove();
    }
  });
});
