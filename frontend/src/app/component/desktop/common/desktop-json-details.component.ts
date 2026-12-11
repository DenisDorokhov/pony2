import {Component, inject, Input, OnInit} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {formatJsonParts, JsonPart} from '../../../utils/json.utils';

@Component({
  imports: [TranslateModule, NgTemplateOutlet],
  selector: 'pony-desktop-json-details',
  templateUrl: './desktop-json-details.component.html',
  styleUrls: ['./desktop-json-details.component.scss']
})
export class DesktopJsonDetailsComponent implements OnInit {

  @Input()
  title!: string;

  @Input()
  value!: string;

  protected readonly activeModal = inject(NgbActiveModal);
  protected parts: JsonPart[] = [];

  ngOnInit(): void {
    this.parts = formatJsonParts(this.value);
  }
}
