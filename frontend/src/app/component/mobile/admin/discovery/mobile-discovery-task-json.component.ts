import {Component, computed, inject, input, signal} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {ActivatedRoute} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {Highlight} from 'ngx-highlightjs';
import FileSaver from 'file-saver';
import {MobileOverlayService} from '../../../../service/mobile-overlay.service';
import {formatFileSize} from '../../../../utils/format.utils';
import {formatJsonParts} from '../../../../utils/json.utils';
import {MobilePanelDirective} from '../../mobile-panel.directive';

const JSON_PREVIEW_LENGTH = 1000;
const JSON_DETAILS_MAX_LENGTH = 20_000;

@Component({
  imports: [Highlight, MobilePanelDirective, NgTemplateOutlet, TranslateModule],
  selector: 'pony-mobile-discovery-task-json',
  templateUrl: './mobile-discovery-task-json.component.html',
  styleUrl: './mobile-discovery-task-json.component.scss'
})
export class MobileDiscoveryTaskJsonComponent {

  readonly taskId = input.required<string>();
  readonly field = input.required<'result' | 'raw-requests' | 'raw-responses'>();
  readonly label = input.required<string>();
  readonly detailsTitle = input.required<string>();
  readonly value = input<string>();

  private readonly route = inject(ActivatedRoute);
  private readonly overlay = inject(MobileOverlayService);

  protected readonly preview = computed(() => {
    const json = this.value();
    if (json == null) {
      return '—';
    }
    return json.length > JSON_PREVIEW_LENGTH ? json.slice(0, JSON_PREVIEW_LENGTH) + '…' : json;
  });
  protected readonly size = computed(() => formatFileSize(new Blob([this.value() ?? '']).size));
  protected readonly panelName = computed(() => `discovery-task-json-${this.field()}`);
  protected readonly openedJson = signal<{taskId: string; value: string} | undefined>(undefined);
  protected readonly detailsValue = computed(() => {
    const name = this.panelName();
    const taskId = this.taskId();
    if (!this.overlay.has(name) || taskId !== this.route.snapshot.paramMap.get('discoveryTaskId')) {
      return undefined;
    }
    const opened = this.openedJson();
    if (opened?.taskId === taskId && this.overlay.has(name, false)) {
      return opened.value;
    }
    const json = this.value();
    return json && json.length <= JSON_DETAILS_MAX_LENGTH && json.trim() ? json : undefined;
  });
  protected readonly parts = computed(() => {
    const json = this.detailsValue();
    return json ? formatJsonParts(json) : [];
  });

  protected showDetails(): void {
    const json = this.value();
    const taskId = this.taskId();
    if (json == null || taskId !== this.route.snapshot.paramMap.get('discoveryTaskId')) {
      return;
    }
    if (json.length > JSON_DETAILS_MAX_LENGTH) {
      FileSaver.saveAs(new File([json], `discovery-task-${taskId}-${this.field()}.json`, {
        type: 'application/json;charset=utf-8'
      }));
    } else if (json.trim()) {
      this.overlay.show(this.panelName());
    }
  }
}
