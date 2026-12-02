import { IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';

/** Delovi Ionic-a koje koristi svaka stranica sa zaglavljem i dugmetom "nazad". */
export const PAGE = [IonHeader, IonToolbar, IonButtons, IonBackButton, IonTitle, IonContent] as const;
