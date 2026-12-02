import { Component } from '@angular/core';
import { TabsLayout, type TabDef } from '../shared/tabs-layout';

@Component({
  imports: [TabsLayout],
  template: `<pf-tabs-layout [tabs]="tabs" />`,
})
export default class ClientTabs {
  protected readonly tabs: TabDef[] = [
    { id: 'today', icon: 'today', label: 'tabs.today' },
    { id: 'training', icon: 'training', label: 'tabs.training' },
    { id: 'nutrition', icon: 'nutrition', label: 'tabs.nutrition' },
    { id: 'checkin', icon: 'checkin', label: 'tabs.checkin' },
    { id: 'profile', icon: 'profile', label: 'tabs.profile', badge: true },
  ];
}
