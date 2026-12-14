import {afterNextRender, Directive, EventEmitter, forwardRef, inject, Input, NgZone, OnDestroy, Output, TemplateRef} from '@angular/core';
import {
  NgbActiveModal, NgbActiveOffcanvas, NgbModal, NgbModalOptions, NgbModalRef,
  NgbOffcanvas, NgbOffcanvasOptions, NgbOffcanvasRef
} from '@ng-bootstrap/ng-bootstrap';
import {MobileViewOverlayService} from '../../service/mobile/mobile-view-overlay.service';
import {MobilePanelId} from './mobile-navigation.model';

@Directive({
  selector: 'ng-template[ponyMobilePanel]',
  providers: [
    {provide: NgbActiveOffcanvas, useExisting: forwardRef(() => MobilePanelDirective)},
    {provide: NgbActiveModal, useExisting: forwardRef(() => MobilePanelDirective)},
  ],
})
export class MobilePanelDirective implements OnDestroy {

  private readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly modal = inject(NgbModal);
  private readonly template = inject(TemplateRef);
  private readonly ngZone = inject(NgZone);

  @Input({alias: 'ponyMobilePanel', required: true}) name!: MobilePanelId;
  @Input() panelItemId?: string;
  @Input() panelOptions?: NgbOffcanvasOptions;
  @Input() modalOptions?: NgbModalOptions;
  @Input() closeOnSuccess = 1;
  @Output() panelOpened = new EventEmitter<void>();
  @Output() panelClosed = new EventEmitter<unknown>();

  private panel: NgbOffcanvasRef | NgbModalRef | undefined;

  constructor() {
    afterNextRender(() => this.ngZone.run(() => {
      this.panelOpened.emit();
      const restoring = this.mobileViewOverlayService.restoringBrowserReload();
      const skipEnterClass = 'pony-skip-panel-enter';
      const defaultPanelClass = 'h-auto rounded-top-4';
      const panel = this.modalOptions ? this.modal.open(this.template, {
        ...this.modalOptions,
        ...(restoring && {
          windowClass: `${this.modalOptions.windowClass ?? ''} ${skipEnterClass}`,
          backdropClass: `${this.modalOptions.backdropClass ?? ''} ${skipEnterClass}`,
        }),
      }) : this.offcanvas.open(this.template, {
        position: 'bottom',
        panelClass: defaultPanelClass,
        ...this.panelOptions,
        ...(restoring && {
          panelClass: `${this.panelOptions?.panelClass ?? defaultPanelClass} ${skipEnterClass}`,
          backdropClass: `${this.panelOptions?.backdropClass ?? ''} ${skipEnterClass}`,
        }),
      });
      this.panel = panel;
      const {name, panelItemId} = this;
      this.mobileViewOverlayService.dialogOpened(name, panelItemId);
      const close = (count: number) => {
        this.mobileViewOverlayService.panelClosing(name, panelItemId);
        if (this.panel) {
          this.panel = undefined;
          this.mobileViewOverlayService.close(count);
        }
      };
      panel.closed.subscribe(result => {
        this.panelClosed.emit(result);
        close(result ? this.closeOnSuccess : 1);
      });
      panel.dismissed.subscribe(() => close(1));
      panel.hidden.subscribe(() => this.mobileViewOverlayService.panelHidden(name, panelItemId));
    }));
  }

  close(result?: unknown): void {
    this.panel?.close(result);
  }

  dismiss(reason?: unknown): void {
    this.panel?.dismiss(reason);
  }

  ngOnDestroy(): void {
    const panel = this.panel;
    this.panel = undefined;
    panel?.dismiss();
  }
}
