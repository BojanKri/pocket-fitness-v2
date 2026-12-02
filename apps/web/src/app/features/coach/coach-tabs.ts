import { Component } from '@angular/core';
import { TabsLayout, type TabDef } from '../shared/tabs-layout';

@Component({
  imports: [TabsLayout],
  template: `<pf-tabs-layout [tabs]="tabs" />`,
})
export default class CoachTabs {
  protected readonly tabs: TabDef[] = [
    { id: 'today', icon: 'today', label: 'tabs.today' },
    { id: 'calendar', icon: 'calendar', label: 'tabs.calendar' },
    { id: 'clients', icon: 'clients', label: 'tabs.clients' },
    { id: 'library', icon: 'library', label: 'tabs.library' },
    { id: 'profile', icon: 'profile', label: 'tabs.profile', badge: true },
  ];
}
