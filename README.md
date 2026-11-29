# AirPods Popup

A GNOME Shell 50 extension that adds a macOS-inspired Bluetooth earbuds indicator and Sound menu to the top panel, plus an animated connection popup.

## Features in 0.1.9

- Uses the AirPods Pro icon image supplied by the user (white-tinted while preserving its exact transparent silhouette) in the panel, Sound menu and connection popup. The panel icon is standalone: no connected-state capsule, background, border, or pill is drawn behind it.
- A live BlueZ battery percentage beside the panel glyph and in the Sound menu when the device reports a battery value.
- A macOS-inspired **Sound** menu with output-volume and microphone-volume sliders backed by PipeWire/WirePlumber `wpctl`.
- Lists the current default audio output and the configured AirPods device. Selecting the AirPods row attempts to set its PipeWire sink as the default output when the matching sink is available.
- Connect and disconnect actions through BlueZ `org.bluez.Device1`.
- Shortcuts to the extension preferences and GNOME Sound Settings.
- A floating connection/disconnection popup with a smooth fade, slide and scale animation.
- Preferences for Bluetooth MAC address, display name, automatic popup and battery visibility.
- Shader-based Liquid Glass popup renderer bundled locally. It does not install or modify the user's main Liquid Glass extension, Dhruva Dock, or Dynamic Music Pill.

## Sound menu and device capability

The Sound menu includes controls that can be supported generically on Linux: system output volume, default input volume, output selection (when WirePlumber exposes a matching sink), Bluetooth connection state, and the battery value advertised by BlueZ.

The tested earbuds expose one combined `org.bluez.Device1.BatteryPercentage` value. The extension displays that single reported percentage; it does not invent separate left, right, or charging-case battery levels. The device does not expose Apple-specific Listening Mode, Spatial Audio, or Conversation Awareness controls, so those controls are intentionally not displayed as fake or non-functional options.

The output and microphone sliders use `wpctl` if it is available. If `wpctl` is unavailable or a PipeWire node cannot be read, the corresponding slider is hidden while Bluetooth status and connection controls remain available.

## Glass rendering

The floating popup uses the bundled `BackdropGlass` renderer and upstream Liquid Glass fragment shaders adapted from the user's local extension source. The renderer uses a popup-local canvas with a transparent shadow margin rather than spanning the monitor. It uses private AirPods-prefixed GObject types, an extension-local stage-paint tracker and shader-source cache, and excludes other Liquid Glass backdrop actors from its relay clones. It does not install the Liquid Glass diagnostics API, change Clutter prototypes, modify global shell state, or clear another extension's shader cache. The popup contents are painted above the glass surface. The glass actor is hidden and frame syncing stops when the popup closes.

Third-party attribution and license details are in `THIRD_PARTY_NOTICES.md` and `third-party/liquid-glass-LICENSE.txt`.

## Battery support

The extension reads `org.bluez.Device1.BatteryPercentage`. Some earbuds expose one combined percentage; others may expose no battery information. This version shows one reported value and does not fabricate separate left/right/case levels.

The default Bluetooth address for the tested device is `AA:C9:43:F0:19:54`.

## Installation

Extract the ZIP, open a terminal in the extracted `AirPods-Popup-v0.1.9` directory, and run:

```bash
bash install.sh
```

Open preferences:

```bash
gnome-extensions prefs airpods-popup@satria.local
```

## Notes

- Target: GNOME Shell 50.
- Bluetooth service: BlueZ (`org.bluez`) on the system D-Bus.
- Sound controls: optional `wpctl` from WirePlumber.
- AirPods Popup's own extension code is GPL-3.0. Bundled Liquid Glass renderer files and shaders retain their upstream MIT license and attribution.

## 0.1.9 changes

- Replaced the previously hand-drawn AirPods glyph with the exact user-provided Icons8 AirPods Pro PNG silhouette, recolored white for visibility on GNOME’s dark panel.
- Reused the same icon asset in the panel indicator, selected audio-output badge and connection popup.
- Reduced the panel glyph to 18 px and removed the connected-state capsule completely. The battery indicator remains separate beside the glyph.

## 0.1.7 changes

- Replaced the old generic earbud drawing with a separated two-earbud glyph closer to the macOS menu-bar symbol.
- Expanded the connected-state capsule and preserved the live panel battery percentage.
- Replaced the minimal status popup menu with a scoped macOS-inspired Sound menu.
- Added functional output-volume and microphone-volume sliders through `wpctl` when available.
- Added current-output identification and an action to select the AirPods PipeWire sink when detected.
- Added BlueZ Connect/Disconnect controls and shortcuts to GNOME Sound Settings and extension preferences.
- Kept battery reporting honest: only one BlueZ aggregate percentage is shown for the tested earbuds.
- All new CSS rules are scoped to the AirPods menu and panel classes. The renderer, shader modules, stage hooks, and GObject classes from 0.1.6 are retained without changes.

## 0.1.6 changes

- Added a dedicated two-earbud AirPods-style symbol, rounded panel pill, battery icon and percentage.

## 0.1.5 changes

- Added a transparent canvas around the rounded glass body so the shader drop shadow is not clipped by the glass actor's rectangular allocation.

## 0.1.4 changes

- Cropped the BackdropGlass actor to a popup-local canvas and added unique AirPods-prefixed GType names to avoid collisions with the original Liquid Glass extension.
- Removed use of shared diagnostics APIs and shader-cache cleanup that could affect another extension.

## 0.1.3 changes

- Replaced the rounded-blur helper with the shader-based `BackdropGlass` renderer adapted from the local Liquid Glass extension.

## 0.1.9 changes

- Removed the connected-state capsule around the panel icon completely: no pill background, border, shadow, or rounded container is drawn.
- Reduced the user-provided AirPods Pro glyph to 18 px for a more restrained GNOME top-panel size.
- Tightened spacing and reduced the battery indicator size while preserving the battery percentage display.
- Kept the Sound menu, Bluetooth integration, Liquid Glass popup renderer, and other extension integrations unchanged.

