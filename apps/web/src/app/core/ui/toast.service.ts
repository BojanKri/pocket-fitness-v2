import { Injectable, inject } from '@angular/core';
import { ToastController } from '@ionic/angular';
import { TranslocoService } from '@jsverse/transloco';
import { errorKey } from '../api/errors';

@Injectable({ providedIn: 'root' })
export class Toasts {
  private readonly ctrl = inject(ToastController);
  private readonly t = inject(TranslocoService);

  async show(key: string, params?: Record<string, unknown>) {
    const toast = await this.ctrl.create({
      message: this.t.translate(key, params),
      duration: 2600,
      position: 'top',
      swipeGesture: 'vertical',
    });
    await toast.present();
  }

  /** Poruka za grešku iz API-ja (prevedena po kodu greške). */
  error(err: unknown) {
    return this.show(errorKey(err));
  }
}
