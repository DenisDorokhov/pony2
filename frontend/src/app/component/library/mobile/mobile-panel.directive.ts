import {afterNextRender, Directive, EventEmitter, forwardRef, inject, Input, NgZone, OnDestroy, Output, TemplateRef} from '@angular/core';
import {
  NgbActiveModal, NgbActiveOffcanvas, NgbModal, NgbModalOptions, NgbModalRef,
  NgbOffcanvas, NgbOffcanvasOptions, NgbOffcanvasRef
} from '@ng-bootstrap/ng-bootstrap';
import {MobileOverlayService} from '../../../service/mobile-overlay.service';

@Directive({
  selector: 'ng-template[ponyMobilePanel]',
  providers: [
    {provide: NgbActiveOffcanvas, useExisting: forwardRef(() => MobilePanelDirective)},
    {provide: NgbActiveModal, useExisting: forwardRef(() => MobilePanelDirective)},
  ],
})
export class MobilePanelDirective implements OnDestroy {

  private readonly overlays = inject(MobileOverlayService);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly modal = inject(NgbModal);
  private readonly template = inject(TemplateRef);
  private readonly ngZone = inject(NgZone);

  @Input({alias: 'ponyMobilePanel', required: true}) name!: string;
  @Input() panelOptions?: NgbOffcanvasOptions;
  @Input() modalOptions?: NgbModalOptions;
  @Input() closeOnSuccess = 1;
  @Output() panelOpened = new EventEmitter<void>();
  @Output() panelClosed = new EventEmitter<unknown>();

  private panel: NgbOffcanvasRef | NgbModalRef | undefined;

  constructor() {
    afterNextRender(() => this.ngZone.run(() => {
      this.panelOpened.emit();
      const panel = this.modalOptions ? this.modal.open(this.template, this.modalOptions) :
        this.offcanvas.open(this.template, {position: 'bottom', panelClass: 'h-auto rounded-top-4', ...this.panelOptions});
      this.panel = panel;
      this.overlays.panelOpened(this.name);
      panel.closed.subscribe(result => {
        this.panelClosed.emit(result);
        this.onClose(result ? this.closeOnSuccess : 1);
      });
      panel.dismissed.subscribe(() => this.onClose(1));
      panel.hidden.subscribe(() => this.overlays.panelHidden(this.name));
    }));
  }

  close(result?: unknown): void {
    this.panel?.close(result);
  }

  dismiss(reason?: unknown): void {
    this.panel?.dismiss(reason);
  }

  private onClose(count: number): void {
    this.overlays.panelClosing(this.name);
    if (this.panel) {
      this.panel = undefined;
      this.overlays.close(count);
    }
  }

  ngOnDestroy(): void {
    const panel = this.panel;
    this.panel = undefined;
    panel?.dismiss();
  }
}
