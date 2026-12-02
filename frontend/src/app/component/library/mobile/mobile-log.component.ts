import {Component, ElementRef, inject, OnDestroy, OnInit, ViewChild} from '@angular/core';
import {
  NgbDropdown,
  NgbDropdownItem,
  NgbDropdownMenu,
  NgbDropdownToggle
} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {LogService} from '../../../service/log.service';
import {LoadingState} from '../../../domain/common.model';
import {LogMessageDto, LogMessagePageDto} from '../../../domain/library.dto';
import {DatePipe} from '@angular/common';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {Subscription} from 'rxjs';
import Level = LogMessageDto.Level;

class LogWithException implements LogMessageDto {

  id!: string;
  date!: string;
  level!: LogMessageDto.Level;
  pattern!: string;
  arguments!: string[];
  text!: string;
  exception?: string;

  constructor(log: LogMessageDto) {
    this.id = log.id;
    this.date = log.date;
    this.level = log.level;
    this.pattern = log.pattern;
    this.arguments = log.arguments;
    this.text = log.text;
    this.exception = LogMessageDto.extractException(log);
  }
}

@Component({
  imports: [TranslateModule, DatePipe, ErrorIndicatorComponent, LoadingIndicatorComponent, NgbDropdownToggle, NgbDropdownMenu,
    NgbDropdownItem, NgbDropdown],
  selector: 'pony-mobile-log',
  templateUrl: './mobile-log.component.html',
  styleUrls: ['./mobile-log.component.scss']
})
export class MobileLogComponent implements OnInit, OnDestroy {

  private readonly logService = inject(LogService);

  readonly LoadingState = LoadingState;

  loadingState: LoadingState = LoadingState.LOADING;

  readonly logLevels: LogMessageDto.Level[] = [Level.INFO, Level.WARN, Level.ERROR];

  logs: LogWithException[] = [];
  page: LogMessagePageDto | undefined;
  minLevel = LogMessageDto.Level.INFO;

  @ViewChild('scroller') containerElement!: ElementRef;

  private pageSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.loadPage();
  }

  ngOnDestroy(): void {
    this.pageSubscription?.unsubscribe();
  }

  private loadPage(pageIndex = 0, pageSize = 30) {
    this.pageSubscription?.unsubscribe();
    this.pageSubscription = this.logService.getLog(
      this.minLevel,
      pageIndex, pageSize
    ).subscribe({
      next: page => {
        this.logs = page.logMessages.map(next => new LogWithException(next));
        this.page = page;
        this.containerElement.nativeElement.scrollTop = 0;
        this.loadingState = page.totalPages > 0 ? LoadingState.LOADED : LoadingState.EMPTY;
      },
      error: () => {
        this.loadingState = LoadingState.ERROR;
      }
    });
  }

  loadPreviousPage() {
    if (this.page && this.page.pageIndex > 0) {
      this.loadPage(this.page.pageIndex - 1);
    }
  }

  loadNextPage() {
    if (this.page && this.page.pageIndex < (this.page.totalPages - 1)) {
      this.loadPage(this.page.pageIndex + 1);
    }
  }

  applyFilter(level: LogMessageDto.Level) {
    this.minLevel = level;
    this.loadPage(0, this.page?.pageSize);
  }
}
