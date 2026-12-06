import {Component, DestroyRef, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormBuilder, ReactiveFormsModule} from '@angular/forms';
import {ActivatedRoute, Router} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {ErrorDto} from '../../domain/common.dto';
import {ServerConnectionService} from '../../service/native/server-connection.service';
import {ThemeService} from '../../service/theme.service';
import {ErrorContainerComponent} from '../common/error-container.component';
import {ErrorComponent} from '../common/error.component';

@Component({
  imports: [ReactiveFormsModule, TranslateModule, ErrorComponent, ErrorContainerComponent],
  selector: 'pony-server-connection',
  templateUrl: './server-connection.component.html',
  styleUrl: './server-connection.component.scss'
})
export class ServerConnectionComponent {

  private readonly serverConnectionService = inject(ServerConnectionService);
  private readonly translateService = inject(TranslateService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly themeService = inject(ThemeService);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    protocol: 'https',
    host: '',
    port: 443,
  });
  protected checking = false;
  protected error: ErrorDto | undefined;

  constructor() {
    const startupError = this.route.snapshot.queryParamMap.get('startupError');
    if (startupError) {
      this.error = this.createError(startupError);
    }
    const origin = this.serverConnectionService.origin;
    if (origin) {
      const url = new URL(origin);
      this.form.setValue({
        protocol: url.protocol === 'https:' ? 'https' : 'http',
        host: url.hostname,
        port: url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80),
      });
    }

    this.form.controls.protocol.valueChanges.pipe(takeUntilDestroyed()).subscribe(protocol => {
      const port = this.form.controls.port;
      if (port.value == null || port.value === (protocol === 'https' ? 80 : 443)) {
        port.setValue(protocol === 'https' ? 443 : 80);
      }
    });
  }

  protected connect() {
    if (this.checking) {
      return;
    }
    const {protocol, host, port} = this.form.getRawValue();
    const url = this.parseServerUrl(protocol, host);
    const fieldViolations: ErrorDto.FieldViolation[] = [];
    if (!url) {
      fieldViolations.push({
        field: 'host',
        code: 'INVALID_SERVER_HOST',
        message: this.translateService.instant('serverConnection.invalidHost'),
        arguments: [],
      });
    }
    if (this.form.controls.port.invalid || !Number.isInteger(port)) {
      fieldViolations.push({
        field: 'port',
        code: 'INVALID_SERVER_PORT',
        message: this.translateService.instant('serverConnection.invalidPort'),
        arguments: [],
      });
    }
    if (!url || fieldViolations.length) {
      this.error = {code: ErrorDto.Code.VALIDATION, message: '', arguments: [], fieldViolations};
      return;
    }

    url.port = String(port);
    this.checking = true;
    this.error = undefined;
    this.serverConnectionService.connect(url.origin).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({restartRequired}) => {
        if (restartRequired || this.route.snapshot.queryParamMap.has('startupError')) {
          window.location.replace('/login');
        } else {
          this.router.navigate(['/login'], {replaceUrl: true});
        }
      },
      error: error => {
        this.checking = false;
        const message = this.translateService.instant(this.serverConnectionService.connectionError(error));
        this.error = this.createError(message);
      },
    });
  }

  private parseServerUrl(protocol: string, host: string): URL | undefined {
    const hostname = host.trim();
    if (!hostname || /[\s/@?#\\%]/.test(hostname) || (hostname.startsWith('[') && !hostname.endsWith(']'))) {
      return undefined;
    }
    const address = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
    try {
      return new URL(`${protocol}://${address}`);
    } catch {
      return undefined;
    }
  }

  private createError(message: string): ErrorDto {
    return {
      code: ErrorDto.Code.UNEXPECTED,
      message,
      arguments: [],
      fieldViolations: [],
    };
  }
}
