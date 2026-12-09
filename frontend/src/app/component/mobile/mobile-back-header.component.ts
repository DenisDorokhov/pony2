import {Component, input} from '@angular/core';
import {QueryParamsHandling, RouterLink, UrlTree} from '@angular/router';

@Component({
  imports: [RouterLink],
  selector: 'pony-mobile-back-header',
  templateUrl: './mobile-back-header.component.html',
  styleUrl: './mobile-back-header.component.scss',
})
export class MobileBackHeaderComponent {

  readonly label = input.required<string>();
  readonly backLink = input.required<string | UrlTree>();
  readonly queryParamsHandling = input<QueryParamsHandling>();
  readonly navigationState = input<Record<string, unknown>>();
}
