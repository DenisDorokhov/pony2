import {Component} from '@angular/core';

@Component({
  selector: 'button[ponyMobileMenuButton]',
  templateUrl: './mobile-menu-button.component.html',
  styleUrl: './mobile-menu-button.component.scss',
  host: {
    class: 'btn border-0',
    type: 'button',
  },
})
export class MobileMenuButtonComponent {
}
