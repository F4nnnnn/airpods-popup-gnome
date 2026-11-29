# AirPods Popup

A GNOME Shell extension that brings a macOS-inspired AirPods experience to the GNOME top panel: a compact AirPods indicator, Bluetooth battery status, a Sound menu, and an animated connection popup with a bundled Liquid Glass renderer.

<p align="center">
  <a href="https://extensions.gnome.org/extension/12057/airpods-popup/">Install from GNOME Extensions</a>
  ·
  <a href="https://github.com/F4nnnnn/airpods-popup-gnome">Source Code</a>
</p>

## Screenshots

<p align="center">
  <a href="screenshots/Screenshot%20From%202026-11-29%2019-58-43.png">
    <img src="screenshots/Screenshot%20From%202026-11-29%2019-58-43.png" width="32%" alt="AirPods Popup screenshot 1">
  </a>
  <a href="screenshots/Screenshot%20From%202026-11-29%2019-59-30.png">
    <img src="screenshots/Screenshot%20From%202026-11-29%2019-59-30.png" width="32%" alt="AirPods Popup screenshot 2">
  </a>
  <a href="screenshots/Screenshot%20From%202026-11-29%2020-00-00.png">
    <img src="screenshots/Screenshot%20From%202026-11-29%2020-00-00.png" width="32%" alt="AirPods Popup screenshot 3">
  </a>
</p>

## Features

- **Top-panel AirPods indicator** – a compact, standalone AirPods icon with no connected-state capsule or background.
- **Bluetooth battery status** – displays the battery percentage reported by BlueZ when the connected device exposes it.
- **macOS-inspired Sound menu** – provides output-volume and microphone-volume controls through PipeWire/WirePlumber when the required audio nodes are available.
- **Audio output selection** – shows the current default output and can select the configured AirPods sink when a matching PipeWire sink is detected.
- **Bluetooth controls** – connect or disconnect the configured device through BlueZ.
- **Connection popup** – displays an animated connect/disconnect popup with fade, slide, and scale transitions.
- **Liquid Glass rendering** – uses the renderer and shaders bundled with this extension. It does not install or modify other desktop extensions.
- **Preferences** – configure the Bluetooth device address, display name, automatic popup behavior, and battery visibility.
- **GNOME integration** – includes shortcuts to this extension's preferences and GNOME Sound Settings.

## Compatibility and Requirements

| Component | Requirement |
|---|---|
| Desktop | GNOME Shell 50 |
| Bluetooth | BlueZ and an AirPods/earbuds device paired with the desktop |
| Audio controls | PipeWire/WirePlumber and `wpctl` (optional; required for volume controls) |

The extension communicates with BlueZ over the system D-Bus. No separate AirPods daemon or companion service is required.

> **Compatibility note:** The published metadata currently targets GNOME Shell 50. Do not force-install it on another GNOME Shell version unless that version is explicitly added to the supported versions and tested.

## Installation

### 1. Install from GNOME Extensions (Recommended)

The easiest way to install AirPods Popup is directly from the GNOME Extensions website.

1. Visit the [AirPods Popup GNOME Extensions page](https://extensions.gnome.org/extension/12057/airpods-popup/).
2. Turn on the installation switch.
3. Confirm the installation prompt.
4. Open the GNOME Extensions app and make sure AirPods Popup is enabled.

The GNOME Extensions website may require the GNOME Shell browser integration to be installed and enabled in your browser.

### 2. Install from an Extension ZIP

1. Download the extension ZIP from the [GNOME Extensions page](https://extensions.gnome.org/extension/12057/airpods-popup/).
2. Open a terminal in the directory where the ZIP was downloaded.
3. Install and enable the extension:

```bash
gnome-extensions install --force "$HOME/Downloads/airpods-popup@satria.local.shell-extension.zip"

gnome-extensions enable airpods-popup@satria.local
```

Replace the ZIP path if you saved it in a different directory.

If GNOME does not load the extension immediately, log out and sign in again, then enable it from the Extensions app or with the command above.

### 3. Install from Source

You can also install AirPods Popup directly from the GitHub source repository.

1. Download the source archive using **Code → Download ZIP** from the [GitHub repository](https://github.com/F4nnnnn/airpods-popup-gnome).
2. Extract the archive.
3. Open a terminal in the extracted project directory.
4. Run the installer:

```bash
bash install.sh
```

The installer copies the extension into your per-user GNOME extensions directory, compiles its GSettings schema, and enables it when `gnome-extensions` is available.

It requires `glib-compile-schemas` (provided by GLib; on Arch Linux, install the `glib2` package if it is missing).

## First-time Setup

1. Pair your AirPods with your computer through **Settings → Bluetooth**.
2. Open the extension preferences:

```bash
gnome-extensions prefs airpods-popup@satria.local
```

3. Set the Bluetooth device address and display name to match your paired device.
4. Connect your AirPods and check the top-panel indicator and Sound menu.

## Settings and Useful Commands

Check the extension status:

```bash
gnome-extensions info airpods-popup@satria.local
```

Open extension preferences:

```bash
gnome-extensions prefs airpods-popup@satria.local
```

Disable the extension:

```bash
gnome-extensions disable airpods-popup@satria.local
```

Enable the extension:

```bash
gnome-extensions enable airpods-popup@satria.local
```

Uninstall the extension:

```bash
gnome-extensions uninstall airpods-popup@satria.local
```

## Notes and Limitations

- Battery information comes from BlueZ's `org.bluez.Device1.BatteryPercentage` property. The extension displays the value reported by the device; it does not generate separate left-earbud, right-earbud, or case percentages when those values are not exposed.
- Output and microphone volume controls depend on `wpctl` and the corresponding PipeWire/WirePlumber nodes. If they are unavailable, the affected controls may be hidden; Bluetooth status and connection controls can still work.
- Selecting the AirPods audio output depends on WirePlumber exposing a matching PipeWire sink.
- AirPods-specific Apple features such as Listening Mode, Spatial Audio, and Conversation Awareness are not presented as controls because this extension does not implement those features.

## Troubleshooting

### The extension does not appear or will not enable

- Check the running GNOME version:

```bash
gnome-shell --version
```

- Confirm that the extension is installed and inspect its status:

```bash
gnome-extensions info airpods-popup@satria.local
```

- After installing manually, log out and sign in again if the extension is not detected by the current GNOME session.

### The battery percentage is missing

- Confirm that the AirPods are paired and connected.
- Some Bluetooth devices do not expose a battery percentage through BlueZ. In that case, there is no battery value for the extension to display.

### The volume sliders or AirPods output option are missing

- Check that PipeWire/WirePlumber is running and that `wpctl` is installed.
- Verify that the AirPods sink is visible in the system audio devices.

When reporting a problem, include your Linux distribution, GNOME Shell version, extension version, and relevant GNOME Shell error messages. Do not include private Bluetooth addresses in public bug reports.

## Packaging for Testing

From the project directory, create a GNOME Shell extension bundle with:

```bash
mkdir -p "$HOME/Downloads"

gnome-extensions pack \
  --force \
  --out-dir="$HOME/Downloads" \
  .
```

The resulting `.shell-extension.zip` can be installed using the ZIP instructions above or uploaded through the GNOME Extensions developer interface.

## License and Attribution

The AirPods Popup extension code is licensed under **GPL-3.0**.

Bundled Liquid Glass renderer components and shaders retain their upstream **MIT** license and attribution.

See the following files for details:

- [`LICENSE`](LICENSE)
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)
- [`third-party/liquid-glass-LICENSE.txt`](third-party/liquid-glass-LICENSE.txt)

## Links

- [Install AirPods Popup](https://extensions.gnome.org/extension/12057/airpods-popup/)
- [GitHub Repository](https://github.com/F4nnnnn/airpods-popup-gnome)
- [Report a Bug](https://github.com/F4nnnnn/airpods-popup-gnome/issues)
