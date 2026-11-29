import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {BackdropGlass, trackViewPaints, untrackViewPaints} from './glass/rendering/backdropGlass.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Slider from 'resource:///org/gnome/shell/ui/slider.js';

const BLUEZ_NAME = 'org.bluez';
const DEVICE_IFACE = 'org.bluez.Device1';
const MEDIA_CONTROL_IFACE = 'org.bluez.MediaControl1';
const BATTERY_IFACE = 'org.bluez.Battery1';
const PROPERTIES_IFACE = 'org.freedesktop.DBus.Properties';
const OBJECT_MANAGER_IFACE = 'org.freedesktop.DBus.ObjectManager';
const FALLBACK_NAME = 'AirPods';
const POPUP_DURATION_SECONDS = 5;
// Extra transparent canvas around the glass body. The shader's drop shadow
// must have room outside the rounded card; otherwise the glass actor's own
// rectangular allocation clips the shadow and creates square corner tabs.
const GLASS_CANVAS_MARGIN = 76;
const WPCTL_SLIDER_DEBOUNCE_MS = 90;

function unpack(value) {
    return value instanceof GLib.Variant ? value.deep_unpack() : value;
}

function dictValue(dict, key) {
    if (!dict || !(key in dict))
        return undefined;

    return unpack(dict[key]);
}

function normalizeAddress(address) {
    return address.trim().toUpperCase();
}

function isValidAddress(address) {
    return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(address);
}

export default class AirPodsPopupExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._deviceAddress = normalizeAddress(this._settings.get_string('device-address'));
        this._devicePath = null;
        this._propertiesSignalId = 0;
        this._batteryPropertiesSignalId = 0;
        this._interfacesAddedSignalId = 0;
        this._interfacesRemovedSignalId = 0;
        this._bluezWatchId = 0;
        this._popupTimeoutId = 0;
        this._settingsSignalIds = [];
        this._connected = false;
        this._battery = null;
        this._deviceAlias = '';
        this._deviceName = this._settings.get_string('device-name').trim() || FALLBACK_NAME;
        this._hasInitialState = false;
        this._popupActor = null;
        this._popupGlass = null;
        this._popupGlassFrameId = 0;
        this._lastPopupGlassSyncUs = 0;
        this._popupGlassGeometryKey = null;
        this._glassViewTracking = false;
        this._menuIsOpen = false;
        this._wpctlDebounceIds = {sink: 0, source: 0};
        this._wpctlPendingValues = {sink: null, source: null};
        this._updatingSoundSliders = false;
        this._airpodsSinkId = null;
        this._defaultSinkId = null;
        this._defaultSinkName = 'Built-in Speakers';
        trackViewPaints();
        this._glassViewTracking = true;
        this._stylesheet = this.dir.get_child('stylesheet.css');
        this._theme = St.ThemeContext.get_for_stage(global.stage).get_theme();

        if (this._stylesheet.query_exists(null))
            this._theme.load_stylesheet(this._stylesheet);

        this._createIndicator();
        this._createPopup();
        this._connectSettings();
        this._watchBluezObjects();

        this._bluezWatchId = Gio.bus_watch_name(
            Gio.BusType.SYSTEM,
            BLUEZ_NAME,
            Gio.BusNameWatcherFlags.NONE,
            () => this._discoverDevice(),
            () => this._clearDevice(true)
        );

        // The bus watcher normally triggers discovery as soon as BlueZ owns
        // its name. This immediate lookup also handles an already-running bus.
        this._discoverDevice();
        this._updateUi();
    }

    disable() {
        if (this._reconnectRecoveryId) {
            GLib.Source.remove(this._reconnectRecoveryId);
            this._reconnectRecoveryId = 0;
        }


        if (this._popupTimeoutId) {
            GLib.Source.remove(this._popupTimeoutId);
            this._popupTimeoutId = 0;
        }

        for (const key of ['sink', 'source']) {
            if (this._wpctlDebounceIds[key]) {
                GLib.Source.remove(this._wpctlDebounceIds[key]);
                this._wpctlDebounceIds[key] = 0;
            }
        }

        if (this._bluezWatchId) {
            Gio.bus_unwatch_name(this._bluezWatchId);
            this._bluezWatchId = 0;
        }

        if (this._interfacesAddedSignalId) {
            Gio.DBus.system.signal_unsubscribe(this._interfacesAddedSignalId);
            this._interfacesAddedSignalId = 0;
        }

        if (this._interfacesRemovedSignalId) {
            Gio.DBus.system.signal_unsubscribe(this._interfacesRemovedSignalId);
            this._interfacesRemovedSignalId = 0;
        }

        if (this._batteryPropertiesSignalId) {
            Gio.DBus.system.signal_unsubscribe(this._batteryPropertiesSignalId);
            this._batteryPropertiesSignalId = 0;
        }

        this._unsubscribeDeviceProperties();
        this._stopPopupGlassSync();

        for (const id of this._settingsSignalIds)
            this._settings.disconnect(id);
        this._settingsSignalIds = [];

        if (this._popupActor) {
            Main.layoutManager.removeChrome(this._popupActor);
            this._popupActor.destroy();
            this._popupActor = null;
        }

        if (this._popupGlass) {
            this._popupGlass.cleanup();
            Main.layoutManager.removeChrome(this._popupGlass);
            this._popupGlass.destroy();
            this._popupGlass = null;
        }

        if (this._glassViewTracking) {
            untrackViewPaints();
            this._glassViewTracking = false;
        }

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        if (this._stylesheet && this._theme) {
            this._theme.unload_stylesheet(this._stylesheet);
            this._stylesheet = null;
            this._theme = null;
        }

        this._settings = null;
    }

    _connectSettings() {
        this._settingsSignalIds.push(
            this._settings.connect('changed::device-address', () => {
                this._deviceAddress = normalizeAddress(this._settings.get_string('device-address'));
                this._hasInitialState = false;
                this._clearDevice(false);
                this._discoverDevice();
                this._updateUi();
            })
        );

        this._settingsSignalIds.push(
            this._settings.connect('changed::device-name', () => {
                this._deviceName = this._settings.get_string('device-name').trim() ||
                    this._deviceAlias || FALLBACK_NAME;
                this._updateUi();
            })
        );

        this._settingsSignalIds.push(
            this._settings.connect('changed::show-battery', () => this._updateUi())
        );

        this._settingsSignalIds.push(
            this._settings.connect('changed::auto-popup', () => this._updateUi())
        );
    }

    _createIndicator() {
        this._indicator = new PanelMenu.Button(0.0, this.metadata.name, false);
        this._indicator.add_style_class_name('airpods-panel-button');

        this._airpodsIcon = new Gio.FileIcon({
            file: this.dir.get_child('icons/airpods-pro-white.png'),
        });

        const box = new St.BoxLayout({style_class: 'airpods-panel-box'});
        this._panelIconBox = new St.BoxLayout({
            style_class: 'airpods-panel-icon-box',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._panelIcon = new St.Icon({
            gicon: this._airpodsIcon,
            style_class: 'airpods-panel-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._panelIconBox.add_child(this._panelIcon);

        this._panelBatteryBox = new St.BoxLayout({
            style_class: 'airpods-panel-battery-box',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._panelBatteryIcon = new St.Icon({
            icon_name: 'battery-level-100-symbolic',
            style_class: 'airpods-panel-battery-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._panelBattery = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'airpods-panel-label',
        });
        this._panelBatteryBox.add_child(this._panelBatteryIcon);
        this._panelBatteryBox.add_child(this._panelBattery);
        this._panelBatteryBox.visible = false;

        box.add_child(this._panelIconBox);
        box.add_child(this._panelBatteryBox);
        this._indicator.add_child(box);
        Main.panel.addToStatusArea(this.uuid, this._indicator);

        // Keep the menu visually scoped to this indicator. The styling below
        // never targets GNOME's shared .popup-menu or any other extension menu.
        this._indicator.menu.actor.add_style_class_name('airpods-sound-menu');
        this._buildSoundMenu();

        this._indicator.menu.connect('open-state-changed', (_menu, open) => {
            this._menuIsOpen = open;
            if (open) {
                this._refreshSoundMenu();
                this._refreshAirPodsAdvancedState();
            }
        });
    }

    _buildSoundMenu() {
        const menu = this._indicator.menu;

        // Sound title and the Bluetooth stereo profile indicator.
        const titleItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'airpods-sound-title-row',
        });
        this._soundTitle = new St.Label({
            text: 'Sound',
            style_class: 'airpods-sound-title',
            x_expand: true,
        });
        this._soundProfile = new St.Label({
            text: 'Bluetooth',
            style_class: 'airpods-sound-profile',
            y_align: Clutter.ActorAlign.CENTER,
        });
        titleItem.add_child(this._soundTitle);
        titleItem.add_child(this._soundProfile);
        this._soundMusicBadge = new St.Label({
            text: '♫',
            style_class: 'airpods-sound-music-badge',
            y_align: Clutter.ActorAlign.CENTER,
        });
        titleItem.add_child(this._soundMusicBadge);
        menu.addMenuItem(titleItem);

        // Output volume slider. This controls the current PipeWire default sink.
        this._outputVolumeRow = this._createVolumeSliderRow(
            'audio-volume-low-symbolic',
            'audio-volume-high-symbolic',
            'sink'
        );
        menu.addMenuItem(this._outputVolumeRow.item);

        // Input volume slider. This controls the current PipeWire default source.
        this._inputVolumeRow = this._createVolumeSliderRow(
            'audio-input-microphone-symbolic',
            'audio-input-microphone-symbolic',
            'source'
        );
        menu.addMenuItem(this._inputVolumeRow.item);

        this._addAirpodsDivider(menu);
        menu.addMenuItem(this._createSectionHeading('Output'));

        this._currentOutputItem = new PopupMenu.PopupBaseMenuItem({
            reactive: true,
            can_focus: true,
            style_class: 'airpods-output-current-item',
        });
        this._currentOutputIcon = new St.Icon({
            icon_name: 'audio-speakers-symbolic',
            style_class: 'airpods-output-device-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._currentOutputIconBadge = new St.Bin({
            style_class: 'airpods-output-icon-badge airpods-output-icon-badge-unselected airpods-output-builtin-icon-badge',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._currentOutputIconBadge.set_child(this._currentOutputIcon);
        this._currentOutputLabel = new St.Label({
            text: 'Default audio output',
            style_class: 'airpods-output-device-label',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        this._currentOutputCheck = new St.Icon({
            icon_name: 'object-select-symbolic',
            style_class: 'airpods-output-check',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._currentOutputItem.add_child(this._currentOutputIconBadge);
        this._currentOutputItem.add_child(this._currentOutputLabel);
        this._currentOutputItem.add_child(this._currentOutputCheck);
        menu.addMenuItem(this._currentOutputItem);
        this._currentOutputItem.connect('activate', () => this._selectBuiltInSpeakers());

        this._airpodsOutputItem = new PopupMenu.PopupBaseMenuItem({
            style_class: 'airpods-output-device-item',
        });
        this._airpodsIconBadge = new St.Bin({
            style_class: 'airpods-output-icon-badge',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._airpodsIconBadge.set_child(new St.Icon({
            gicon: this._airpodsIcon,
            style_class: 'airpods-output-airpods-icon',
        }));
        const deviceTextBox = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'airpods-output-text-box',
        });
        this._airpodsOutputName = new St.Label({
            text: this._deviceName,
            style_class: 'airpods-output-device-label',
        });
        this._airpodsOutputStatus = new St.Label({
            text: 'Not connected',
            style_class: 'airpods-output-device-subtitle',
        });
        deviceTextBox.add_child(this._airpodsOutputName);
        deviceTextBox.add_child(this._airpodsOutputStatus);
        this._airpodsBatteryBox = new St.BoxLayout({
            style_class: 'airpods-output-battery-box',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._airpodsBatteryIcon = new St.Icon({
            icon_name: 'battery-level-100-symbolic',
            style_class: 'airpods-output-battery-icon',
        });
        this._airpodsBatteryLabel = new St.Label({
            text: '',
            style_class: 'airpods-output-battery-label',
        });
        this._airpodsBatteryBox.add_child(this._airpodsBatteryIcon);
        this._airpodsBatteryBox.add_child(this._airpodsBatteryLabel);
        this._airpodsOutputCheck = new St.Icon({
            icon_name: 'pan-down-symbolic',
            style_class: 'airpods-output-check',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._airpodsOutputItem.add_child(this._airpodsIconBadge);
        this._airpodsOutputItem.add_child(deviceTextBox);
        deviceTextBox.add_child(this._airpodsBatteryBox);
        this._airpodsOutputItem.add_child(this._airpodsOutputCheck);
        this._airpodsOutputItem.connect('activate', () => this._selectAirPodsOutput());
        menu.addMenuItem(this._airpodsOutputItem);

        this._addAirpodsDivider(menu);
        this._createAirPodsAdvancedControls(menu);
        this._prefsAction = new PopupMenu.PopupMenuItem('AirPods Pro Settings…');
        this._prefsAction.connect('activate', () => this._launchCommand(['gnome-extensions', 'prefs', this.uuid]));
        menu.addMenuItem(this._prefsAction);
        this._soundSettingsAction = new PopupMenu.PopupMenuItem('Sound Settings…');
        this._soundSettingsAction.connect('activate', () => this._launchCommand(['gnome-control-center', 'sound']));
        menu.addMenuItem(this._soundSettingsAction);
    }

    _addAirpodsDivider(menu) {
        const separatorItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'airpods-sound-divider-item',
        });
        const line = new St.Widget({
            style_class: 'airpods-sound-divider-line',
            height: 1,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        separatorItem.add_child(line);
        menu.addMenuItem(separatorItem);
    }

    _createAirPodsAdvancedControls(menu) {
        if (this._airpodsAdvancedControlsCreated)
            return;
        this._airpodsAdvancedControlsCreated = true;
        this._updatingAirPodsConversationSwitch = false;
        this._airPodsModeItems = {};
        this._airPodsSpatialItems = {};
        this._airPodsConversationItems = {};
        // Keep command feedback available to existing callbacks without adding
        // a status line that is not present in the macOS Sound panel reference.
        this._airPodsFeatureInfo = new St.Label({text: '', visible: false});

        const addDivider = () => {
            if (typeof this._addAirpodsDivider === 'function')
                this._addAirpodsDivider(menu);
            else
                menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        };

        menu.addMenuItem(this._createSectionHeading('Listening Mode'));
        const listeningModes = [
            ['transparency', 'Transparency', 'weather-clear-symbolic'],
            ['adaptive', 'Adaptive', 'weather-few-clouds-symbolic'],
            ['anc', 'Noise Cancellation', 'audio-volume-muted-symbolic'],
        ];
        for (const [mode, label, iconName] of listeningModes) {
            this._airPodsModeItems[mode] = this._createAirPodsFeatureOption(
                menu, label, iconName, true,
                () => this._runAirPodsFeatureCommand(['mode', mode], `Listening Mode: ${label}`)
            );
        }

        addDivider();
        menu.addMenuItem(this._createSectionHeading('Spatialise Stereo'));
        for (const [mode, label, iconName, available] of [
            ['off', 'Off', 'audio-speakers-symbolic', true],
            ['fixed', 'Fixed', 'audio-x-generic-symbolic', true],
            // Keep the reference row visible, but do not pretend it is active:
            // head-pose streaming and live HRTF rotation are not yet wired here.
            ['head-tracked', 'Head Tracked', 'view-refresh-symbolic', false],
        ]) {
            this._airPodsSpatialItems[mode] = this._createAirPodsFeatureOption(
                menu, label, iconName, available,
                available
                    ? () => this._runAirPodsFeatureCommand(['spatial', mode], `Spatialise Stereo: ${label}`)
                    : null
            );
        }

        addDivider();
        menu.addMenuItem(this._createSectionHeading('Conversation Awareness'));
        for (const [value, label, iconName] of [
            ['off', 'Off', 'user-invisible-symbolic'],
            ['on', 'On', 'user-available-symbolic'],
        ]) {
            this._airPodsConversationItems[value] = this._createAirPodsFeatureOption(
                menu, label, iconName, true,
                () => this._runAirPodsFeatureCommand(
                    ['conversation', value], `Conversation Awareness: ${label}`
                )
            );
        }
        addDivider();
    }

    _createAirPodsFeatureOption(menu, label, iconName, available, onActivate) {
        const item = new PopupMenu.PopupBaseMenuItem({
            reactive: available,
            can_focus: available,
            style_class: available
                ? 'airpods-feature-option-item'
                : 'airpods-feature-option-item airpods-feature-option-disabled',
        });
        const check = new St.Icon({
            icon_name: 'object-select-symbolic',
            style_class: 'airpods-feature-check-icon',
            visible: true,
            opacity: 0,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const icon = new St.Icon({
            icon_name: iconName,
            style_class: 'airpods-feature-option-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const text = new St.Label({
            text: label,
            style_class: 'airpods-feature-option-label',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        item.add_child(check);
        item.add_child(icon);
        item.add_child(text);
        item._airpodsCheckIcon = check;
        item._airpodsOptionLabel = text;
        if (available && onActivate)
            item.connect('activate', onActivate);
        menu.addMenuItem(item);
        return item;
    }

    _runAirPodsHelper(args, callback = null) {
        const helper = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'airpods-aap-control.py']);
        const argv = [helper, ...args];
        if (args[0] !== 'spatial')
            argv.push('--mac', this._deviceAddress || 'AA:C9:43:F0:19:54');

        try {
            const proc = Gio.Subprocess.new(
                argv,
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
            proc.communicate_utf8_async(null, null, (subprocess, result) => {
                try {
                    const output = subprocess.communicate_utf8_finish(result);
                    const stdout = output.length >= 3 ? output[1] : output[0];
                    const stderr = output.length >= 3 ? output[2] : output[1];
                    const ok = subprocess.get_successful();
                    if (callback)
                        callback(ok, stdout || '', stderr || '');
                    else if (!ok)
                        console.warn(`${this.metadata.name}: ${stderr || stdout || 'AirPods helper failed.'}`);
                    else if (stdout)
                        console.info(`${this.metadata.name}: ${stdout.trim()}`);
                } catch (error) {
                    if (callback)
                        callback(false, '', error.message);
                    else
                        console.warn(`${this.metadata.name}: ${error.message}`);
                }
            });
        } catch (error) {
            if (callback)
                callback(false, '', error.message);
            else
                console.warn(`${this.metadata.name}: ${error.message}`);
        }
    }

    _runAirPodsFeatureCommand(args, title) {
        /* Ignore the cached Device1 connection flag; query AAP live. */
        this._airPodsFeatureInfo.text = `${title}…`;
        this._runAirPodsHelper(args, (ok, stdout, stderr) => {
            const message = (ok ? stdout : stderr || stdout).trim();
            this._airPodsFeatureInfo.text = message || (ok ? `${title}: perintah terkirim.` : `${title}: gagal.`);
            if (!ok)
                console.warn(`${this.metadata.name}: ${message}`);
            if (this._menuIsOpen)
                this._refreshAirPodsAdvancedState();
        });
    }

    _refreshAirPodsAdvancedState() {
        if (!this._airPodsModeItems || !this._airPodsFeatureInfo)
            return;
        /* Ignore the cached Device1 connection flag; query AAP live. */

        this._runAirPodsHelper(['status'], (ok, stdout, stderr) => {
            if (!ok) {
                console.warn(`${this.metadata.name}: ${stderr.trim() || 'Tidak dapat membaca status AirPods.'}`);
                return;
            }
            try {
                const state = JSON.parse(stdout);
                for (const items of [this._airPodsModeItems, this._airPodsSpatialItems, this._airPodsConversationItems]) {
                    for (const item of Object.values(items))
                        item._airpodsCheckIcon.opacity = 0;
                }
                if (state.mode) {
                    for (const [mode, item] of Object.entries(this._airPodsModeItems))
                        item._airpodsCheckIcon.opacity = mode === state.mode ? 255 : 0;
                }
                if (state.spatial) {
                    for (const [mode, item] of Object.entries(this._airPodsSpatialItems))
                        item._airpodsCheckIcon.opacity = mode === state.spatial ? 255 : 0;
                }
                if (typeof state.conversation === 'boolean') {
                    for (const [mode, item] of Object.entries(this._airPodsConversationItems))
                        item._airpodsCheckIcon.opacity = ((mode === 'on') === state.conversation) ? 255 : 0;
                }
            } catch (error) {
                console.warn(`${this.metadata.name}: status AirPods tidak terbaca: ${error.message}`);
            }
        });
    }

    _createSectionHeading(text) {
        const item = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'airpods-sound-section-heading-row',
        });
        item.add_child(new St.Label({
            text,
            style_class: 'airpods-sound-section-heading',
        }));
        return item;
    }

    _createVolumeSliderRow(leftIconName, rightIconName, target) {
        const item = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'airpods-sound-slider-row',
        });
        const leftIcon = new St.Icon({
            icon_name: leftIconName,
            style_class: 'airpods-sound-slider-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const slider = new Slider.Slider(0.5);
        slider.add_style_class_name('airpods-sound-slider');
        slider.x_expand = true;
        const rightIcon = new St.Icon({
            icon_name: rightIconName,
            style_class: 'airpods-sound-slider-icon airpods-sound-slider-icon-end',
            y_align: Clutter.ActorAlign.CENTER,
        });
        item.add_child(leftIcon);
        item.add_child(slider);
        item.add_child(rightIcon);
        // Shell's Slider inherits BarLevel: value changes are exposed as
        // notify::value (not a value-changed signal).
        slider.connect('notify::value', () => {
            if (!this._updatingSoundSliders)
                this._queueWpctlVolume(target, slider.value);
        });
        slider.connect('drag-end', () => this._flushWpctlVolume(target));
        return {item, slider};
    }

    _refreshSoundMenu() {
        if (!this._indicator)
            return;

        // Refresh BlueZ Battery1 data when opening the Sound menu. This is
        // separate from the top-panel indicator, which intentionally stays hidden.
        if (this._connected && this._devicePath && typeof this._readBatteryPercentage === 'function') {
            const latestBattery = this._readBatteryPercentage();
            if (latestBattery !== null && latestBattery !== undefined)
                this._battery = latestBattery;
        }

        const status = this._readWpctlStatus();
        this._builtInSinkId = this._findBuiltInSpeakerSink(status);
        const sinkVolume = this._readWpctlVolume('@DEFAULT_AUDIO_SINK@');
        const sourceVolume = this._readWpctlVolume('@DEFAULT_AUDIO_SOURCE@');

        this._airpodsSinkId = null;
        this._defaultSinkId = null;
        this._defaultSinkName = 'Built-in Speakers';

        if (status) {
            for (const sink of status.sinks) {
                if (sink.isDefault) {
                    this._defaultSinkId = sink.id;
                    this._defaultSinkName = sink.name;
                }
                const addressToken = this._deviceAddress.replaceAll(':', '_').toLowerCase();
                const alias = (this._deviceAlias || this._deviceName).toLowerCase();
                const sinkName = sink.name.toLowerCase();
                if (sinkName.includes(addressToken) ||
                    (alias.length > 2 && sinkName.includes(alias))) {
                    this._airpodsSinkId = sink.id;
                }
            }
        }

        const currentSinkName = this._defaultSinkName || 'Built-in Speakers';
        const outputLabel = /^(bluez_output|alsa_output)/i.test(currentSinkName) || /bluez_output/i.test(currentSinkName)
            ? 'Built-in Speakers'
            : currentSinkName;
        this._currentOutputLabel.text = outputLabel;
        this._currentOutputItem.visible = true;
        this._currentOutputCheck.visible = Boolean(
            this._builtInSinkId !== null && this._defaultSinkId !== null &&
            String(this._defaultSinkId) === String(this._builtInSinkId)
        );
        this._currentOutputCheck.visible = Boolean(
            this._builtInSinkId !== null && this._defaultSinkId !== null &&
            String(this._defaultSinkId) === String(this._builtInSinkId)
        );
        this._airpodsOutputCheck.visible = true;

        this._updatingSoundSliders = true;
        if (sinkVolume !== null) {
            this._outputVolumeRow.item.visible = true;
            this._outputVolumeRow.slider.value = sinkVolume;
        } else {
            this._outputVolumeRow.item.visible = false;
        }
        if (sourceVolume !== null) {
            this._inputVolumeRow.item.visible = true;
            this._inputVolumeRow.slider.value = sourceVolume;
        } else {
            this._inputVolumeRow.item.visible = false;
        }
        this._updatingSoundSliders = false;

        this._updateUi();
    }

    _readWpctlStatus() {
        try {
            const process = Gio.Subprocess.new(
                ['wpctl', 'status', '-n'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
            const [communicated, stdout] = process.communicate_utf8(null, null);
            if (!communicated || !process.get_successful())
                return null;

            const sinks = [];
            let inSinks = false;
            for (const rawLine of stdout.split(/\r?\n/)) {
                if (/\bSinks:\s*$/.test(rawLine.trim())) {
                    inSinks = true;
                    continue;
                }
                if (/\bSources:\s*$/.test(rawLine.trim()))
                    inSinks = false;
                if (!inSinks)
                    continue;

                const line = rawLine.replace(/[│├└─]/g, ' ').trim();
                const match = line.match(/^(\*)?\s*(\d+)\.\s+(.+?)(?:\s+\[vol:.*)?$/);
                if (!match)
                    continue;
                sinks.push({
                    id: Number(match[2]),
                    name: match[3].trim(),
                    isDefault: Boolean(match[1]),
                });
            }
            return {sinks};
        } catch (error) {
            return null;
        }
    }

    _readWpctlVolume(target) {
        try {
            const process = Gio.Subprocess.new(
                ['wpctl', 'get-volume', target],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
            const [communicated, stdout] = process.communicate_utf8(null, null);
            if (!communicated || !process.get_successful())
                return null;
            const match = stdout.match(/Volume:\s*([0-9]+(?:\.[0-9]+)?)/);
            if (!match)
                return null;
            return Math.max(0, Math.min(1, Number(match[1])));
        } catch (error) {
            return null;
        }
    }

    _queueWpctlVolume(target, value) {
        const key = target === 'sink' ? 'sink' : 'source';
        this._wpctlPendingValues[key] = Math.max(0, Math.min(1, Number(value)));
        if (this._wpctlDebounceIds[key])
            GLib.Source.remove(this._wpctlDebounceIds[key]);

        this._wpctlDebounceIds[key] = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            WPCTL_SLIDER_DEBOUNCE_MS,
            () => {
                this._wpctlDebounceIds[key] = 0;
                this._flushWpctlVolume(key);
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _flushWpctlVolume(key) {
        if (this._wpctlDebounceIds[key]) {
            GLib.Source.remove(this._wpctlDebounceIds[key]);
            this._wpctlDebounceIds[key] = 0;
        }
        const value = this._wpctlPendingValues[key];
        if (value === null || value === undefined)
            return;
        this._wpctlPendingValues[key] = null;
        const target = key === 'sink' ? '@DEFAULT_AUDIO_SINK@' : '@DEFAULT_AUDIO_SOURCE@';
        this._launchCommand(['wpctl', 'set-volume', target, value.toFixed(2)]);
    }

    _inspectWpctlNode(id) {
        try {
            const process = Gio.Subprocess.new(
                ['wpctl', 'inspect', String(id)],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
            const [communicated, stdout] = process.communicate_utf8(null, null);
            if (!communicated || !process.get_successful())
                return '';
            return stdout || '';
        } catch (error) {
            console.debug(`${this.metadata.name}: wpctl inspect ${id} failed: ${error.message}`);
            return '';
        }
    }

    _findBuiltInSpeakerSink(status) {
        if (!status || !Array.isArray(status.sinks))
            return null;

        const candidates = [];
        for (const sink of status.sinks) {
            const name = String(sink.name || '');
            const lowerName = name.toLowerCase();

            // The user's built-in playback endpoint is exposed as
            // "HDMI / DisplayPort - Built-in Audio". Never select loopback,
            // analogue loopback, Bluetooth, virtual or monitor nodes.
            if (/bluez|bluetooth|virtual|loopback|monitor|filter|easyeffects/.test(lowerName))
                continue;

            const details = this._inspectWpctlNode(sink.id);
            const combined = `${lowerName}\n${details}`.toLowerCase();
            if (/analog\s+output\s*[-–—]\s*loopback|loopback/.test(combined))
                continue;

            const isHdmi = /hdmi|displayport|display-port/.test(combined);
            const isBuiltInAudio = /built.?in audio|built.?in|internal/.test(combined);
            if (!isHdmi || !isBuiltInAudio)
                continue;

            let score = 100;
            if (/hdmi\s*\/\s*displayport\s*[-–—]\s*built.?in audio/.test(combined))
                score += 100;
            if (/hdmi-stereo|hdmi-surround|displayport/.test(lowerName))
                score += 30;
            if (/speakers?/.test(combined))
                score += 15;
            if (sink.isDefault)
                score += 5;

            candidates.push({id: sink.id, score, name});
        }

        candidates.sort((a, b) => b.score - a.score);
        if (!candidates.length) {
            console.warn(`${this.metadata.name}: HDMI / DisplayPort - Built-in Audio sink was not found. Analogue and loopback sinks are intentionally ignored.`);
            return null;
        }

        // If multiple HDMI outputs match, prefer the current default when it
        // is among them; otherwise only select a uniquely highest-ranked node.
        if (candidates.length > 1 && candidates[0].score === candidates[1].score) {
            const current = candidates.find(candidate =>
                String(candidate.id) === String(this._defaultSinkId));
            if (current)
                return current.id;
            console.warn(`${this.metadata.name}: multiple HDMI / DisplayPort built-in sinks found; refusing to guess.`);
            return null;
        }

        console.debug(`${this.metadata.name}: Built-in Speakers mapped to HDMI / DisplayPort sink ${candidates[0].name} (id ${candidates[0].id}).`);
        return candidates[0].id;
    }

    _selectBuiltInSpeakers() {
        if (this._builtInSinkId === null || this._builtInSinkId === undefined) {
            this._refreshSoundMenu();
        }

        if (this._builtInSinkId === null || this._builtInSinkId === undefined) {
            console.warn(`${this.metadata.name}: Built-in Speakers was not found. Check 'wpctl status -n' and 'wpctl inspect ID'.`);
            this._launchCommand(['gnome-control-center', 'sound']);
            return;
        }

        if (this._defaultSinkId !== null &&
            String(this._defaultSinkId) === String(this._builtInSinkId))
            return;

        // WirePlumber remembers this default output and routes new auto-connected
        // playback streams to the selected node.
        this._launchCommand(['wpctl', 'set-default', String(this._builtInSinkId)]);
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            if (this._menuIsOpen)
                this._refreshSoundMenu();
            return GLib.SOURCE_REMOVE;
        });
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => {
            if (this._menuIsOpen)
                this._refreshSoundMenu();
            return GLib.SOURCE_REMOVE;
        });
    }

    _runWpctlSync(args) {
        try {
            const proc = Gio.Subprocess.new(
                ['wpctl', ...args.map(value => String(value))],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
            const [communicated, stdout, stderr] = proc.communicate_utf8(null, null);
            if (!communicated || !proc.get_successful()) {
                const message = String(stderr || stdout || 'wpctl command failed').trim();
                console.warn(`${this.metadata.name}: wpctl ${args.join(' ')} failed: ${message}`);
                return null;
            }
            return String(stdout || '').trim();
        } catch (error) {
            console.warn(`${this.metadata.name}: cannot run wpctl ${args.join(' ')}: ${error.message}`);
            return null;
        }
    }

    _findLiveAirPodsSink() {
        // Resolve a fresh PipeWire node ID on every click. WirePlumber can
        // assign a different ID after a Bluetooth disconnect/reconnect.
        const status = this._runWpctlSync(['status', '-n']);
        if (!status)
            return null;

        const configuredAddress = String(this._deviceAddress || 'AA:C9:43:F0:19:54')
            .toLowerCase().replace(/[^0-9a-f]/g, '');
        let inSinks = false;
        const candidates = [];

        for (const rawLine of status.split(/\r?\n/)) {
            const line = rawLine.replace(/[│├└─]/g, ' ').trim();
            if (/^Sinks:\s*$/i.test(line)) {
                inSinks = true;
                continue;
            }
            if (inSinks && /^(Sources|Filters|Streams):\s*$/i.test(line))
                break;
            if (!inSinks)
                continue;

            const match = line.match(/^\*?\s*(\d+)\.\s+([^\s]+)/);
            if (!match)
                continue;

            const id = match[1];
            const nodeName = match[2];
            if (!/^bluez_output\./i.test(nodeName))
                continue;

            const details = this._runWpctlSync(['inspect', id]) || '';
            const addressMatch = details.match(/api\.bluez5\.address\s*=\s*"([0-9a-f:]{17})"/i);
            const reportedAddress = addressMatch
                ? addressMatch[1].toLowerCase().replace(/[^0-9a-f]/g, '')
                : '';
            const normalizedNode = `${nodeName}\n${details}`.toLowerCase().replace(/[^0-9a-f]/g, '');

            const exactMatch = reportedAddress
                ? reportedAddress === configuredAddress
                : normalizedNode.includes(configuredAddress);
            if (!exactMatch)
                continue;

            const descriptionMatch = details.match(/node\.description\s*=\s*"([^"]+)"/i);
            candidates.push({
                id: Number(id),
                name: nodeName,
                description: descriptionMatch ? descriptionMatch[1] : nodeName,
                address: reportedAddress || configuredAddress,
            });
        }

        if (candidates.length !== 1) {
            console.warn(`${this.metadata.name}: expected one AirPods sink for ${this._deviceAddress || 'configured device'}, found ${candidates.length}.`);
            return null;
        }
        return candidates[0];
    }

    _selectAirPodsOutput() {
        const sink = this._findLiveAirPodsSink();
        if (!sink) {
            console.warn(`${this.metadata.name}: AirPods A2DP output is not available yet. Reconnect the earbuds and try again.`);
            this._refreshSoundMenu();
            return;
        }

        // Update the cached ID before changing the default so the output
        // highlight/check state can immediately use the live sink identity.
        this._airpodsSinkId = sink.id;
        const result = this._runWpctlSync(['set-default', String(sink.id)]);
        if (result === null) {
            this._refreshSoundMenu();
            return;
        }

        // Verify the change from PipeWire's live default node, not from the
        // click event. This also catches a disappearing sink during routing.
        const verify = () => {
            const active = this._runWpctlSync(['inspect', '@DEFAULT_AUDIO_SINK@']) || '';
            const activeAddress = active.match(/api\.bluez5\.address\s*=\s*"([0-9a-f:]{17})"/i);
            const activeNode = active.match(/node\.name\s*=\s*"([^"]+)"/i);
            const normalizedAddress = activeAddress
                ? activeAddress[1].toLowerCase().replace(/[^0-9a-f]/g, '')
                : '';
            const expectedAddress = sink.address.toLowerCase().replace(/[^0-9a-f]/g, '');
            const switched = normalizedAddress === expectedAddress ||
                (activeNode && activeNode[1] === sink.name);

            if (switched) {
                console.debug(`${this.metadata.name}: active output is now ${sink.description} (sink ${sink.id}).`);
            } else {
                console.warn(`${this.metadata.name}: wpctl set-default returned, but the default output has not switched to ${sink.name} yet.`);
            }
            this._refreshSoundMenu();
            return GLib.SOURCE_REMOVE;
        };

        // First refresh after WirePlumber applies the new default, then verify once more.
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, verify);
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 850, () => {
            this._refreshSoundMenu();
            return GLib.SOURCE_REMOVE;
        });
    }

    _toggleAirPodsConnection() {
        if (!this._devicePath) {
            this._discoverDevice();
            if (!this._devicePath) {
                console.warn(`${this.metadata.name}: Bluetooth device is not present in BlueZ yet`);
                return;
            }
        }
        const method = this._connected ? 'Disconnect' : 'Connect';
        Gio.DBus.system.call(
            BLUEZ_NAME,
            this._devicePath,
            DEVICE_IFACE,
            method,
            null,
            null,
            Gio.DBusCallFlags.NONE,
            12000,
            null,
            (connection, result) => {
                try {
                    connection.call_finish(result);
                } catch (error) {
                    console.warn(`${this.metadata.name}: Bluetooth ${method} failed: ${error.message}`);
                }
                this._discoverDevice();
            }
        );
    }

    _launchCommand(argv) {
        try {
            const process = Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
            process.wait_async(null, (proc, result) => {
                try {
                    proc.wait_finish(result);
                } catch (error) {
                    console.debug(`${this.metadata.name}: command failed: ${error.message}`);
                }
            });
        } catch (error) {
            console.warn(`${this.metadata.name}: could not launch ${argv[0]}: ${error.message}`);
        }
    }

    _createPopup() {
        // Use the actual shader-based BackdropGlass renderer from the local
        // Liquid Glass extension source, bundled with AirPods-specific GTypes
        // and a popup-sized backdrop actor so it stays isolated from other glass.
        this._glassLogger = {
            log: message => console.log(`${this.metadata.name}: ${message}`),
            warn: message => console.warn(`${this.metadata.name}: ${message}`),
            error: message => console.error(`${this.metadata.name}: ${message}`),
        };
        this._popupGlass = new BackdropGlass({
            extensionPath: this.dir.get_path(),
            logger: this._glassLogger,
            owner: 'airpods-popup',
            // Do not clone other extensions' Liquid Glass backdrop actors.
            // The real stage framebuffer still contains their rendered output;
            // excluding their actors avoids nested backdrop-relay interactions.
            excludeRelaySource: actor => actor.get_name?.() === 'liquid-glass-bg-actor',
        });
        this._popupGlass.setPadding(0);
        this._popupGlass.setBlurRadius(23);
        this._popupGlass.setCornerRadius(27);
        this._popupGlass.setTintColor(0.105, 0.12, 0.15);
        this._popupGlass.setTintStrength(0.16);
        this._popupGlass.setBrightness(1.025);
        this._popupGlass.setContrast(1.06);
        this._popupGlass.setSaturation(1.08);
        this._popupGlass.setShadowMaxRadius(68);
        this._popupGlass.setSurfaceLightEnabled(true);
        this._popupGlass.setCornerSmoothingEnabled(true);
        this._popupGlass.opacity = 0;
        this._popupGlass.hide();

        this._popupActor = new St.BoxLayout({
            vertical: true,
            width: 360,
            style_class: 'airpods-popup-card',
            reactive: false,
        });

        const header = new St.BoxLayout({
            style_class: 'airpods-popup-header',
        });
        this._popupIcon = new St.Icon({
            gicon: this._airpodsIcon,
            icon_size: 36,
            style_class: 'airpods-popup-device-icon',
        });

        const titleBox = new St.BoxLayout({
            vertical: true,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            style_class: 'airpods-popup-title-box',
        });
        this._popupTitle = new St.Label({
            text: this._deviceName,
            style_class: 'airpods-popup-title',
        });
        this._popupSubtitle = new St.Label({
            text: 'Bluetooth earbuds',
            style_class: 'airpods-popup-subtitle',
        });
        titleBox.add_child(this._popupTitle);
        titleBox.add_child(this._popupSubtitle);

        this._popupStatus = new St.Label({
            text: 'CONNECTED',
            style_class: 'airpods-popup-status',
            y_align: Clutter.ActorAlign.CENTER,
        });

        header.add_child(this._popupIcon);
        header.add_child(titleBox);
        header.add_child(this._popupStatus);
        this._popupActor.add_child(header);

        this._popupDivider = new St.Widget({
            style_class: 'airpods-popup-divider',
            height: 1,
            x_expand: true,
        });
        this._popupActor.add_child(this._popupDivider);

        this._popupBatteryRow = new St.BoxLayout({
            style_class: 'airpods-popup-battery-row',
        });
        this._popupBatteryIcon = new St.Icon({
            icon_name: 'battery-good-symbolic',
            icon_size: 20,
            style_class: 'airpods-popup-battery-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._popupBatteryLabel = new St.Label({
            text: 'Battery unavailable',
            style_class: 'airpods-popup-battery-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._popupBatteryRow.add_child(this._popupBatteryIcon);
        this._popupBatteryRow.add_child(this._popupBatteryLabel);
        this._popupActor.add_child(this._popupBatteryRow);

        this._popupFooter = new St.Label({
            text: 'Bluetooth',
            style_class: 'airpods-popup-footer',
            x_align: Clutter.ActorAlign.END,
            x_expand: true,
        });
        this._popupActor.add_child(this._popupFooter);
        this._popupFooter.hide();

        this._popupActor.hide();

        // Order is important: the glass samples the stage first, and the
        // transparent content card is painted above it.
        Main.layoutManager.addChrome(this._popupGlass);
        Main.layoutManager.addChrome(this._popupActor);
    }

    _startPopupGlassSync() {
        if (this._popupGlassFrameId)
            return;

        this._lastPopupGlassSyncUs = 0;
        this._popupGlassFrameId = global.stage.connect('before-update', () => {
            if (!this._popupActor?.visible || !this._popupGlass?.visible)
                return;

            // GNOME can emit multiple view updates inside one physical frame.
            const now = GLib.get_monotonic_time();
            if (now - this._lastPopupGlassSyncUs < 4000)
                return;
            this._lastPopupGlassSyncUs = now;

            try {
                this._syncPopupGlassGeometry();
                this._popupGlass.syncSources();
            } catch (error) {
                console.error(`${this.metadata.name}: glass frame sync failed: ${error.stack ?? error}`);
            }
        });
    }

    _stopPopupGlassSync() {
        if (!this._popupGlassFrameId)
            return;
        global.stage.disconnect(this._popupGlassFrameId);
        this._popupGlassFrameId = 0;
        this._lastPopupGlassSyncUs = 0;
    }

    _syncPopupGlassGeometry() {
        if (!this._popupActor || !this._popupGlass || !this._popupActor.visible)
            return;

        // The shader draws both the rounded body and its soft drop shadow.
        // Give that shadow a transparent canvas outside the card; when the
        // glass actor is exactly card-sized, the shadow is clipped at the
        // actor's rectangular allocation and leaves visible square corner tabs.
        const bounds = this._popupActor.get_transformed_extents();
        const cardX = Math.round(bounds.origin.x);
        const cardY = Math.round(bounds.origin.y);
        const cardWidth = Math.max(1, Math.ceil(bounds.size.width));
        const cardHeight = Math.max(1, Math.ceil(bounds.size.height));
        if (![cardX, cardY, cardWidth, cardHeight].every(Number.isFinite) ||
            cardWidth < 1 || cardHeight < 1)
            return;

        const margin = GLASS_CANVAS_MARGIN;
        const glassX = cardX - margin;
        const glassY = cardY - margin;
        const canvasWidth = cardWidth + margin * 2;
        const canvasHeight = cardHeight + margin * 2;

        if (Math.abs(this._popupGlass.x - glassX) > 0.5 ||
            Math.abs(this._popupGlass.y - glassY) > 0.5)
            this._popupGlass.set_position(glassX, glassY);

        const geometryKey = `${cardWidth}:${cardHeight}:${margin}`;
        if (this._popupGlassGeometryKey !== geometryKey) {
            this._popupGlass.set_size(canvasWidth, canvasHeight);
            this._popupGlass.setResolution(canvasWidth, canvasHeight);
            // Keep the actual liquid-glass body exactly aligned with the card;
            // only its shadow and sampling canvas extend beyond these bounds.
            this._popupGlass.setGlassGeometry(margin, margin, cardWidth, cardHeight);
            this._popupGlassGeometryKey = geometryKey;
        }
    }

    _watchBluezObjects() {
        if (this._deviceConnected === undefined)
            this._deviceConnected = false;
        if (this._mediaConnected === undefined)
            this._mediaConnected = false;

        if (!this._batteryPropertiesSignalId) {
            this._batteryPropertiesSignalId = Gio.DBus.system.signal_subscribe(
                BLUEZ_NAME,
                PROPERTIES_IFACE,
                'PropertiesChanged',
                null,
                null,
                Gio.DBusSignalFlags.NONE,
                (_connection, _sender, objectPath, _interfaceName, _signalName, parameters) => {
                    if (!this._devicePath ||
                        (objectPath !== this._devicePath && !objectPath.startsWith(`${this._devicePath}/`)))
                        return;

                    const [changedInterface, changedProperties, invalidatedProperties] = parameters.deep_unpack();

                    if (changedInterface === MEDIA_CONTROL_IFACE) {
                        let mediaConnected = dictValue(changedProperties, 'Connected');
                        if (mediaConnected === undefined || invalidatedProperties.includes('Connected')) {
                            const latest = this._readMediaControlConnected();
                            if (latest !== null)
                                mediaConnected = latest;
                        }

                        if (mediaConnected !== undefined && mediaConnected !== null) {
                            this._mediaConnected = Boolean(mediaConnected);
                            this._applyState(
                                this._deviceConnected || this._mediaConnected,
                                this._battery,
                                this._deviceAlias,
                                true
                            );
                        }
                        return;
                    }

                    if (changedInterface !== BATTERY_IFACE)
                        return;

                    let percentage = dictValue(changedProperties, 'Percentage');
                    if (percentage === undefined || percentage === null ||
                        invalidatedProperties.includes('Percentage')) {
                        percentage = this._readBatteryPercentage();
                    }

                    if (percentage !== null && percentage !== undefined)
                        this._applyState(this._connected, percentage, this._deviceAlias, false);
                }
            );
        }
        this._interfacesAddedSignalId = Gio.DBus.system.signal_subscribe(
            BLUEZ_NAME,
            OBJECT_MANAGER_IFACE,
            'InterfacesAdded',
            '/',
            null,
            Gio.DBusSignalFlags.NONE,
            (_connection, _sender, _objectPath, _interfaceName, _signalName, parameters) => {
                const [objectPath, interfaces] = parameters.deep_unpack();
                const deviceProperties = interfaces[DEVICE_IFACE];
                if (!deviceProperties)
                    return;

                const address = dictValue(deviceProperties, 'Address');
                if (typeof address === 'string' &&
                    normalizeAddress(address) === this._deviceAddress) {
                    this._setDevicePath(objectPath);
                }
            }
        );

        this._interfacesRemovedSignalId = Gio.DBus.system.signal_subscribe(
            BLUEZ_NAME,
            OBJECT_MANAGER_IFACE,
            'InterfacesRemoved',
            '/',
            null,
            Gio.DBusSignalFlags.NONE,
            (_connection, _sender, _objectPath, _interfaceName, _signalName, parameters) => {
                const [objectPath, interfaces] = parameters.deep_unpack();
                if (objectPath === this._devicePath && interfaces.includes(DEVICE_IFACE))
                    this._clearDevice(true);
            }
        );
    }

    _discoverDevice() {
        if (!this._settings || !isValidAddress(this._deviceAddress))
            return;

        try {
            const reply = Gio.DBus.system.call_sync(
                BLUEZ_NAME,
                '/',
                OBJECT_MANAGER_IFACE,
                'GetManagedObjects',
                null,
                new GLib.VariantType('(a{oa{sa{sv}}})'),
                Gio.DBusCallFlags.NONE,
                1500,
                null
            );
            const managedObjects = reply.deep_unpack()[0];

            for (const [objectPath, interfaces] of Object.entries(managedObjects)) {
                const deviceProperties = interfaces[DEVICE_IFACE];
                if (!deviceProperties)
                    continue;

                const address = dictValue(deviceProperties, 'Address');
                if (typeof address === 'string' &&
                    normalizeAddress(address) === this._deviceAddress) {
                     this._setDevicePath(objectPath);
                    return;
                }
            }

             if (this._devicePath)
                this._clearDevice(false);
        } catch (error) {
            // BlueZ may be starting up or temporarily unavailable.
            console.debug(`${this.metadata.name}: device discovery unavailable: ${error.message}`);
        }
    }

    _setDevicePath(objectPath) {
        if (this._devicePath === objectPath && this._propertiesSignalId)
            return;

        this._unsubscribeDeviceProperties();
        this._devicePath = objectPath;

        this._propertiesSignalId = Gio.DBus.system.signal_subscribe(
            BLUEZ_NAME,
            PROPERTIES_IFACE,
            'PropertiesChanged',
            objectPath,
            DEVICE_IFACE,
            Gio.DBusSignalFlags.NONE,
            (_connection, _sender, _path, _interfaceName, _signalName, parameters) => {
                const [interfaceName, changedProperties, invalidatedProperties] = parameters.deep_unpack();
                if (interfaceName !== DEVICE_IFACE)
                    return;

                let connected = this._deviceConnected || this._mediaConnected;
                let battery = this._battery;
                let alias = this._deviceAlias;
                let relevantChange = false;

                if ('Connected' in changedProperties) {
                    this._deviceConnected = Boolean(dictValue(changedProperties, 'Connected'));
                    connected = this._deviceConnected || this._mediaConnected;
                    relevantChange = true;
                }

                if ('BatteryPercentage' in changedProperties) {
                    battery = dictValue(changedProperties, 'BatteryPercentage');
                    relevantChange = true;
                } else if (invalidatedProperties.includes('BatteryPercentage')) {
                    battery = null;
                    relevantChange = true;
                }

                if ('Alias' in changedProperties) {
                    alias = dictValue(changedProperties, 'Alias');
                    relevantChange = true;
                }

                if (relevantChange)
                    this._applyState(connected, battery, alias, true);
            }
        );

        this._readDeviceProperties();
    }

    _readMediaControlConnected() {
        if (!this._devicePath)
            return null;

        try {
            const reply = Gio.DBus.system.call_sync(
                BLUEZ_NAME,
                this._devicePath,
                PROPERTIES_IFACE,
                'GetAll',
                new GLib.Variant('(s)', [MEDIA_CONTROL_IFACE]),
                new GLib.VariantType('(a{sv})'),
                Gio.DBusCallFlags.NONE,
                1000,
                null
            );
            const properties = reply.deep_unpack()[0];
            const connected = dictValue(properties, 'Connected');
            return connected === undefined ? null : Boolean(connected);
        } catch (_) {
            return null;
        }
    }

    _readDeviceProperties() {
        if (!this._devicePath)
            return;

        try {
            const reply = Gio.DBus.system.call_sync(
                BLUEZ_NAME,
                this._devicePath,
                PROPERTIES_IFACE,
                'GetAll',
                new GLib.Variant('(s)', [DEVICE_IFACE]),
                new GLib.VariantType('(a{sv})'),
                Gio.DBusCallFlags.NONE,
                1500,
                null
            );
            const properties = reply.deep_unpack()[0];
            this._deviceConnected = Boolean(dictValue(properties, 'Connected'));
            const mediaConnected = this._readMediaControlConnected();
            this._mediaConnected = mediaConnected === null ? false : mediaConnected;
            const connected = this._deviceConnected || this._mediaConnected;
            const deviceBattery = dictValue(properties, 'BatteryPercentage');
            const alias = dictValue(properties, 'Alias') ||
                dictValue(properties, 'Name') || this._deviceAlias;
            const battery = this._readBatteryPercentage(deviceBattery);

            this._applyState(connected, battery, alias, true);
        } catch (error) {
            console.debug(`${this.metadata.name}: could not read device properties: ${error.message}`);
            // Battery1 can still be queried independently if Device1's GetAll failed.
            const battery = this._readBatteryPercentage();
            if (battery !== null)
                this._applyState(this._connected, battery, this._deviceAlias, false);
        }
    }

    _readBatteryPercentage(deviceBatteryFallback = null) {
        if (!this._devicePath)
            return null;

        const toPercent = value => {
            if (value === null || value === undefined)
                return null;
            const number = Number(value);
            return Number.isFinite(number) && number >= 0 && number <= 100
                ? Math.round(number)
                : null;
        };

        // Preferred BlueZ API: org.bluez.Battery1.Percentage on the device path.
        try {
            const reply = Gio.DBus.system.call_sync(
                BLUEZ_NAME,
                this._devicePath,
                PROPERTIES_IFACE,
                'GetAll',
                new GLib.Variant('(s)', [BATTERY_IFACE]),
                new GLib.VariantType('(a{sv})'),
                Gio.DBusCallFlags.NONE,
                1200,
                null
            );
            const properties = reply.deep_unpack()[0];
            const percentage = toPercent(dictValue(properties, 'Percentage'));
            if (percentage !== null)
                return percentage;
        } catch (_) {
            // Some devices expose only the legacy Device1 battery property.
        }

        // Compatibility fallback for BlueZ versions/devices exposing this value on Device1.
        const legacy = toPercent(deviceBatteryFallback);
        if (legacy !== null)
            return legacy;

        // Some headsets expose one or more component Battery1 objects below the device path.
        try {
            const reply = Gio.DBus.system.call_sync(
                BLUEZ_NAME,
                '/',
                OBJECT_MANAGER_IFACE,
                'GetManagedObjects',
                null,
                new GLib.VariantType('(a{oa{sa{sv}}})'),
                Gio.DBusCallFlags.NONE,
                1500,
                null
            );
            const objects = reply.deep_unpack()[0];
            const levels = [];
            for (const [objectPath, interfaces] of Object.entries(objects)) {
                const properties = interfaces[BATTERY_IFACE];
                if (!properties)
                    continue;
                const device = dictValue(properties, 'Device');
                const belongsToDevice = objectPath === this._devicePath ||
                    objectPath.startsWith(`${this._devicePath}/`) ||
                    device === this._devicePath;
                if (!belongsToDevice)
                    continue;
                const percentage = toPercent(dictValue(properties, 'Percentage'));
                if (percentage !== null)
                    levels.push(percentage);
            }
            if (levels.length === 1)
                return levels[0];
            if (levels.length > 1)
                return Math.round(levels.reduce((sum, value) => sum + value, 0) / levels.length);
        } catch (error) {
            console.debug(`${this.metadata.name}: Battery1 object scan failed: ${error.message}`);
        }

        return null;
    }

    _unsubscribeDeviceProperties() {
        if (this._propertiesSignalId) {
            Gio.DBus.system.signal_unsubscribe(this._propertiesSignalId);
            this._propertiesSignalId = 0;
        }
    }

    _clearDevice(announceDisconnect) {
        this._unsubscribeDeviceProperties();
        this._devicePath = null;
        this._deviceConnected = false;
        this._mediaConnected = false;

        if (announceDisconnect && this._hasInitialState)
            this._applyState(false, null, this._deviceAlias, true);
        else {
            this._connected = false;
            this._battery = null;
            this._updateUi();
        }
    }

    _applyState(connected, battery, alias, allowTransition) {
        const previousConnected = this._connected;
        this._connected = Boolean(connected);

        if (!this._connected) {
            this._battery = null;
        } else if (battery !== null && battery !== undefined) {
            const percentage = Number(battery);
            if (Number.isFinite(percentage) && percentage >= 0 && percentage <= 100)
                this._battery = Math.round(percentage);
        }

        if (typeof alias === 'string' && alias.trim())
            this._deviceAlias = alias.trim();

        this._deviceName = this._settings.get_string('device-name').trim() ||
            this._deviceAlias || FALLBACK_NAME;

        const wasInitialized = this._hasInitialState;
        this._hasInitialState = true;

        // A headset may publish Battery1 a moment after the audio connection is ready.
        if (this._connected && this._battery === null && this._devicePath)
            this._battery = this._readBatteryPercentage();
        this._updateUi();

        if (this._connected && !previousConnected)
            this._scheduleAirPodsReconnectRecovery();

        if (allowTransition && wasInitialized && previousConnected !== this._connected &&
            this._settings.get_boolean('auto-popup')) {
            this._showPopup();
        }
    }

    _syncOutputSelectionVisuals() {
        const defaultId = this._defaultSinkId;
        const builtInSelected = defaultId !== null && defaultId !== undefined &&
            this._builtInSinkId !== null && this._builtInSinkId !== undefined &&
            String(defaultId) === String(this._builtInSinkId);
        const airPodsSelected = defaultId !== null && defaultId !== undefined &&
            this._airpodsSinkId !== null && this._airpodsSinkId !== undefined &&
            String(defaultId) === String(this._airpodsSinkId);

        const setSelected = (badge, selected) => {
            if (!badge)
                return;
            badge.remove_style_class_name('airpods-output-icon-badge-selected');
            badge.remove_style_class_name('airpods-output-icon-badge-unselected');
            badge.add_style_class_name(selected
                ? 'airpods-output-icon-badge-selected'
                : 'airpods-output-icon-badge-unselected');
        };

        setSelected(this._currentOutputIconBadge, builtInSelected);
        setSelected(this._airpodsIconBadge, airPodsSelected);

        if (this._currentOutputIcon) {
            this._currentOutputIcon.remove_style_class_name('airpods-output-device-icon-selected');
            this._currentOutputIcon.add_style_class_name(builtInSelected
                ? 'airpods-output-device-icon-selected'
                : 'airpods-output-device-icon-unselected');
        }
        if (this._airpodsIconBadge) {
            const glyph = this._airpodsIconBadge.get_child();
            if (glyph) {
                glyph.opacity = airPodsSelected ? 255 : 155;
            }
        }
    }

    _scheduleAirPodsReconnectRecovery() {
        if (this._reconnectRecoveryId) {
            GLib.Source.remove(this._reconnectRecoveryId);
            this._reconnectRecoveryId = 0;
        }

        let attempts = 0;
        this._reconnectRecoveryId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            850,
            () => {
                attempts++;
                if (!this._indicator || !this._connected || !this._devicePath) {
                    if (attempts >= 6) {
                        this._reconnectRecoveryId = 0;
                        return GLib.SOURCE_REMOVE;
                    }
                    return GLib.SOURCE_CONTINUE;
                }

                try {
                    this._readDeviceProperties();
                } catch (error) {
                    console.debug(`${this.metadata.name}: reconnect battery refresh: ${error.message}`);
                }

                let latestBattery = null;
                if (typeof this._readBatteryPercentage === 'function') {
                    try {
                        latestBattery = this._readBatteryPercentage();
                    } catch (error) {
                        console.debug(`${this.metadata.name}: Battery1 retry: ${error.message}`);
                    }
                }
                if (latestBattery !== null && latestBattery !== undefined && Number.isFinite(Number(latestBattery))) {
                    this._battery = Number(latestBattery);
                    this._updateUi();
                }

                // Retry AAP status once more after the accessory has had time to
                // recreate its PSM 0x1001 service following Bluetooth reconnect.
                if (attempts === 1 || attempts === 3) {
                    if (typeof this._refreshAirPodsAdvancedState === 'function')
                        this._refreshAirPodsAdvancedState();
                }
                if (this._menuIsOpen && typeof this._refreshSoundMenu === 'function')
                    this._refreshSoundMenu();

                if (attempts >= 6 || (latestBattery !== null && latestBattery !== undefined && attempts >= 2)) {
                    this._reconnectRecoveryId = 0;
                    return GLib.SOURCE_REMOVE;
                }
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    _updateUi() {
        if (!this._indicator)
            return;

        const showBattery = this._settings.get_boolean('show-battery');
        const hasBattery = this._connected && showBattery && this._battery !== null;
        const batteryLevel = hasBattery
            ? Math.max(0, Math.min(100, Math.round(this._battery / 10) * 10))
            : 100;

        this._panelBattery.text = hasBattery ? `${this._battery}%` : '';
        this._panelBattery.text = '';
        this._panelBatteryBox.visible = false; // Hidden only in the top panel. // Battery stays off the top panel.
        this._panelIcon.opacity = this._connected ? 255 : 178;
        this._panelBatteryIcon.icon_name = `battery-level-${batteryLevel}-symbolic`;

        this._indicator.opacity = 255;

        if (this._soundProfile)
            this._soundProfile.text = this._connected ? 'Stereo' : 'Bluetooth';
        if (this._airpodsOutputName)
            this._airpodsOutputName.text = this._deviceName;
        if (this._airpodsOutputStatus)
            this._airpodsOutputStatus.text = this._connected ? 'Bluetooth audio' : 'Not connected';
        this._airpodsOutputStatus.visible = false;
        if (this._airpodsBatteryBox) {
            this._airpodsBatteryBox.visible = hasBattery;
            if (hasBattery) {
                this._airpodsBatteryLabel.text = `${this._battery}%`;
                this._airpodsBatteryIcon.icon_name = `battery-level-${batteryLevel}-symbolic`;
            }
        }
        if (this._connectionAction)
            this._connectionAction.label.text = this._connected ? 'Disconnect AirPods' : 'Connect AirPods';
        if (this._currentOutputCheck && this._airpodsOutputCheck) {
            const selected = Boolean(
                this._connected && this._airpodsSinkId &&
                this._defaultSinkId === this._airpodsSinkId
            );
            // Hide the technical BlueZ output row when AirPods is the active output.
            // The friendly AirPods device row below remains visible and keeps its battery/status.
            this._currentOutputItem.visible = true;
            this._currentOutputCheck.visible = Boolean(
            this._builtInSinkId !== null && this._defaultSinkId !== null &&
            String(this._defaultSinkId) === String(this._builtInSinkId)
        );
            this._airpodsOutputCheck.visible = true;
        }
        this._syncOutputSelectionVisuals();
    }

    _showPopup() {
        if (!this._popupActor || !this._popupGlass)
            return;

        if (this._popupTimeoutId) {
            GLib.Source.remove(this._popupTimeoutId);
            this._popupTimeoutId = 0;
        }

        const connected = this._connected;
        const showBattery = this._settings.get_boolean('show-battery');
        const hasBattery = connected && showBattery && this._battery !== null;

        this._popupTitle.text = this._deviceName;
        this._popupSubtitle.text = connected ? 'Bluetooth earbuds' : 'Bluetooth device';
        this._popupStatus.text = connected ? 'CONNECTED' : 'DISCONNECTED';
        this._popupStatus.style_class = connected
            ? 'airpods-popup-status airpods-popup-status-connected'
            : 'airpods-popup-status airpods-popup-status-disconnected';
        this._popupIcon.opacity = connected ? 255 : 170;

        this._popupBatteryRow.visible = hasBattery;
        if (hasBattery) {
            this._popupBatteryLabel.text = `${this._battery}% battery remaining`;
            this._popupBatteryIcon.icon_name = this._battery <= 20
                ? 'battery-low-symbolic'
                : 'battery-good-symbolic';
        }

        const monitor = Main.layoutManager.primaryMonitor;
        const monitorX = monitor?.x ?? 0;
        const monitorY = monitor?.y ?? 0;
        const monitorWidth = monitor?.width ?? global.stage.width;
        const width = Math.min(360, Math.max(240, monitorWidth - 24));
        const x = monitorX + Math.max(12, Math.round((monitorWidth - width) / 2));
        const y = monitorY + (Main.panel.height || 32) + 14;

        this._popupActor.set_position(x, y);
        this._popupActor.set_width(width);
        this._popupActor.remove_all_transitions();
        this._popupActor.opacity = 0;
        this._popupActor.translation_y = -12;
        this._popupActor.scale_x = 0.97;
        this._popupActor.scale_y = 0.97;

        this._popupGlass.remove_all_transitions();
        this._popupGlass.opacity = 0;
        this._popupGlass.show();
        this._popupActor.show();

        this._syncPopupGlassGeometry();
        this._startPopupGlassSync();

        this._popupGlass.ease({
            opacity: 255,
            duration: 300,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });
        this._popupActor.ease({
            opacity: 255,
            translation_y: 0,
            scale_x: 1,
            scale_y: 1,
            duration: 300,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });

        this._popupTimeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            POPUP_DURATION_SECONDS,
            () => {
                this._popupTimeoutId = 0;
                this._hidePopup();
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _hidePopup() {
        if (!this._popupActor || !this._popupActor.visible)
            return;

        this._popupActor.remove_all_transitions();
        this._popupGlass?.remove_all_transitions();

        this._popupGlass?.ease({
            opacity: 0,
            duration: 180,
            mode: Clutter.AnimationMode.EASE_IN_CUBIC,
        });

        this._popupActor.ease({
            opacity: 0,
            translation_y: -10,
            duration: 180,
            mode: Clutter.AnimationMode.EASE_IN_CUBIC,
            onComplete: () => {
                if (this._popupActor) {
                    this._popupActor.hide();
                    this._popupActor.translation_y = 0;
                    this._popupActor.scale_x = 1;
                    this._popupActor.scale_y = 1;
                }
                this._popupGlass?.hide();
                this._popupGlassGeometryKey = null;
                this._stopPopupGlassSync();
            },
        });
    }

}
