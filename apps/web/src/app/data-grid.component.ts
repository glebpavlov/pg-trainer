import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { I18nService } from './i18n.service';

@Component({
  selector: 'app-data-grid',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="data-grid-wrap">
      <table class="data-grid">
        <thead>
          <tr>
            @for (column of columns; track $index) {
              <th>{{ column }}</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (row of rows; track $index) {
            <tr>
              @for (cell of row; track $index) {
                <td>
                  @if (cell === null) {
                    <span class="null-value">NULL</span>
                  } @else {
                    {{ cell }}
                  }
                </td>
              }
            </tr>
          }
          @if (rows.length === 0) {
            <tr>
              <td class="empty-grid" [attr.colspan]="columns.length || 1">{{ i18n.t('grid.empty') }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class DataGridComponent {
  readonly i18n = inject(I18nService);

  @Input({ required: true }) columns!: string[];
  @Input({ required: true }) rows!: (string | null)[][];
}
