import {Component, DestroyRef, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormBuilder, ReactiveFormsModule} from '@angular/forms';
import {Router} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {ServerConnectionService} from '../../service/native/server-connection.service';
import {ThemeService} from '../../service/theme.service';

@Component({
  imports: [ReactiveFormsModule, TranslateModule],
  selector: 'pony-server-connection',
  templateUrl: './server-connection.component.html',
  styleUrl: './server-connection.component.scss'
})
export class ServerConnectionComponent {

  private readonly serverConnectionService = inject(ServerConnectionService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly themeService = inject(ThemeService);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    protocol: 'https',
    host: '',
    port: 443,
  });
  protected checking = false;
  protected error = this.serverConnectionService.startupError;

  constructor() {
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
    const hostname = host.trim();
    const address = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
    let origin: string;
    try {
      if (!hostname || /[\s/@?#\\%]/.test(hostname)) {
        throw new Error();
      }
      origin = new URL(`${protocol}://${address}:${port}`).origin;
    } catch {
      this.error = 'serverConnection.invalidHost';
      return;
    }

    this.checking = true;
    this.error = undefined;
    this.serverConnectionService.connect(origin).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({restartRequired}) => {
        if (restartRequired) {
          window.location.replace('/login');
        } else {
          this.router.navigate(['/login'], {replaceUrl: true});
        }
      },
      error: error => {
        this.checking = false;
        this.error = this.serverConnectionService.connectionError(error);
      },
    });
  }
}
