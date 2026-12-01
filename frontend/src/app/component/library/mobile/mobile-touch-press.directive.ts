import {Directive, input, OnDestroy} from '@angular/core';

@Directive({
  selector: 'button[ponyMobileTouchPress]',
  exportAs: 'ponyMobileTouchPress',
  host: {
    '(pointerdown)': 'press($event)',
    '(pointerup)': 'clear()',
    '(pointercancel)': 'clear()',
    '(lostpointercapture)': 'clear()',
  },
})
export class MobileTouchPressDirective implements OnDestroy {

  readonly ponyMobileTouchPress = input.required<HTMLElement>();

  private pressedRow: HTMLElement | undefined;

  protected press(event: PointerEvent): void {
    if (event.pointerType === 'touch' && event.isPrimary) {
      this.pressedRow = this.ponyMobileTouchPress();
      this.pressedRow.classList.add('pressed');
    }
  }

  clear(): void {
    this.pressedRow?.classList.remove('pressed');
    this.pressedRow = undefined;
  }

  ngOnDestroy(): void {
    this.clear();
  }
}
