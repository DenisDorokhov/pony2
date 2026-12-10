import {Component, input, output} from '@angular/core';

@Component({
  selector: 'pony-mobile-menu-button',
  templateUrl: './mobile-menu-button.component.html',
  styleUrl: './mobile-menu-button.component.scss',
})
export class MobileMenuButtonComponent {
  readonly title = input.required<string>();
  readonly disabled = input(false);
  readonly menuRequested = output<void>();
}
