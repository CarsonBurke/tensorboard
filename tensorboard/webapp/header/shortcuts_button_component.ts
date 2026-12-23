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
import {DOCUMENT} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Inject,
  NgZone,
  OnDestroy,
  OnInit,
} from '@angular/core';
import {MatDialog} from '@angular/material/dialog';
import {fromEvent, Subject} from 'rxjs';
import {filter, takeUntil} from 'rxjs/operators';
import {getTypingTarget, isShortcutKeyDown} from '../util/keyboard_shortcuts';
import {ShortcutsDialogComponent} from './shortcuts_dialog_component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
  selector: 'app-header-shortcuts-button',
  template: `
    <button
      mat-icon-button
      aria-label="Help and keyboard shortcuts"
      title="Help and keyboard shortcuts (?)"
      (click)="openDialog()"
    >
      <mat-icon svgIcon="help_outline_24px"></mat-icon>
    </button>
  `,
})
export class ShortcutsButtonComponent implements OnInit, OnDestroy {
  private readonly ngUnsubscribe = new Subject<void>();

  constructor(
    private readonly dialog: MatDialog,
    private readonly ngZone: NgZone,
    @Inject(DOCUMENT) private readonly document: Document
  ) {}

  ngOnInit() {
    // Key presses elsewhere in the app need no change detection.
    this.ngZone.runOutsideAngular(() => {
      fromEvent<KeyboardEvent>(this.document, 'keydown')
        .pipe(
          takeUntil(this.ngUnsubscribe),
          filter(
            (event) =>
              event.key === '?' &&
              isShortcutKeyDown(event, this.document) &&
              !getTypingTarget(event)
          )
        )
        .subscribe((event) => {
          event.preventDefault();
          this.ngZone.run(() => this.openDialog());
        });
    });
  }

  ngOnDestroy() {
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  openDialog() {
    this.dialog.open(ShortcutsDialogComponent, {width: '480px'});
  }
}
