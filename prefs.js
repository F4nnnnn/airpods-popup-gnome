import Gio from 'gi://Gio';
import Adw from 'gi://Adw';

import {
    ExtensionPreferences,
    gettext as _,
} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class AirPodsPopupPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({
            title: _('AirPods Popup'),
            icon_name: 'audio-headphones-symbolic',
        });
        window.add(page);

        const deviceGroup = new Adw.PreferencesGroup({
            title: _('Bluetooth device'),
            description: _('Choose the earbuds that AirPods Popup should monitor.'),
        });
        page.add(deviceGroup);

        const addressRow = new Adw.EntryRow({
            title: _('Bluetooth MAC address'),
        });
        addressRow.text = settings.get_string('device-address');
        addressRow.connect('changed', () => {
            settings.set_string('device-address', addressRow.text.trim());
        });
        deviceGroup.add(addressRow);

        const nameRow = new Adw.EntryRow({
            title: _('Custom display name (optional)'),
        });
        nameRow.text = settings.get_string('device-name');
        nameRow.connect('changed', () => {
            settings.set_string('device-name', nameRow.text);
        });
        deviceGroup.add(nameRow);

        const behaviorGroup = new Adw.PreferencesGroup({
            title: _('Popup and panel'),
            description: _('Customize how connection changes are displayed.'),
        });
        page.add(behaviorGroup);

        const autoPopupRow = new Adw.SwitchRow({
            title: _('Show popup automatically'),
            subtitle: _('Display a floating card when the earbuds connect or disconnect.'),
        });
        settings.bind('auto-popup', autoPopupRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behaviorGroup.add(autoPopupRow);

        const batteryRow = new Adw.SwitchRow({
            title: _('Show battery percentage'),
            subtitle: _('Show the battery level in the top panel and popup when available.'),
        });
        settings.bind('show-battery', batteryRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behaviorGroup.add(batteryRow);
    }
}
