# AirPods Popup

A GNOME Shell extension that brings a macOS-inspired AirPods experience to the GNOME top panel: a compact AirPods indicator, Bluetooth battery status, a Sound menu, and an animated connection popup with a bundled Liquid Glass renderer.

<p align="center">
  <a href="https://extensions.gnome.org/extension/12057/airpods-popup/">Install from GNOME Extensions</a>
  ·
  <a href="https://github.com/F4nnnnn/airpods-popup-gnome">Source code</a>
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

## Compatibility and requirements

| Component | Requirement |
| --- | --- |
| Desktop | GNOME Shell 50 |
| Bluetooth | BlueZ and an AirPods/earbuds device paired with the desktop |
| Audio controls | PipeWire/WirePlumber and `wpctl` (optional; required for the volume controls) |

The extension communicates with BlueZ over the system D-Bus. No separate AirPods daemon or companion service is required.

> **Compatibility note:** The published metadata currently targets GNOME Shell 50. Do not force-install it on another GNOME Shell version unless that version is explicitly added to the supported versions and tested.

## Installation

### 1. Install from GNOME Extensions (recommended)

1. Open the [AirPods Popup page on GNOME Extensions](https://extensions.gnome.org/extension/12057/airpods-popup/).
2. Turn on the installation switch and confirm the prompt.
3. Open the GNOME **Extensions** app to check that **AirPods Popup** is enabled.

The GNOME Extensions website may require the GNOME Shell browser integration to be installed and enabled in your browser. You can also find and install the extension using a compatible GNOME extension manager.

### 2. Install from an extension ZIP

Download the extension bundle ZIP from the GNOME Extensions page, then run:

```bash
gnome-extensions install --force "$HOME/Downloads/airpods-popup@satria.local.shell-extension.zip"
gnome-extensions enable airpods-popup@satria.local
```

Replace the ZIP path if you saved it in a different directory. If GNOME does not load the extension immediately, log out and sign in again, then enable it from the Extensions app or with the command above.

### 3. Install from the source archive

1. Download the source archive using **Code → Download ZIP** on the [GitHub repository](https://github.com/F4nnnnn/airpods-popup-gnome).
2. Extract the archive.
3. Open a terminal in the extracted project directory and run:

```bash
bash install.sh
```

The installer copies the extension into your per-user GNOME extensions directory, compiles its GSettings schema, and enables it when `gnome-extensions` is available. It requires `glib-compile-schemas` (provided by GLib; on Arch Linux, install the `glib2` package if it is missing).

## First-time setup

1. Pair your AirPods with the computer through **Settings → Bluetooth**.
2. Open the extension preferences:

   ```bash
   gnome-extensions prefs airpods-popup@satria.local
   ```

3. Set the Bluetooth device address and display name to match your paired device.
4. Connect the AirPods and check the panel indicator and Sound menu.

## Settings and useful commands

```bash
# Check extension status
gnome-extensions info airpods-popup@satria.local

# Open preferences
gnome-extensions prefs airpods-popup@satria.local

# Disable the extension
gnome-extensions disable airpods-popup@satria.local

# Enable the extension
gnome-extensions enable airpods-popup@satria.local

# Uninstall the extension
gnome-extensions uninstall airpods-popup@satria.local
```

## Notes and limitations

- Battery information comes from BlueZ's `org.bluez.Device1.BatteryPercentage` property. The extension shows the value the device reports; it does not generate separate left-earbud, right-earbud, or case percentages when those values are not exposed.
- Output and microphone volume controls depend on `wpctl` and the corresponding PipeWire/WirePlumber nodes. If they are unavailable, the affected controls may be hidden; Bluetooth status and connection controls can still work.
- Selecting the AirPods audio output depends on WirePlumber exposing a matching PipeWire sink.
- AirPods-specific Apple features such as Listening Mode, Spatial Audio, and Conversation Awareness are not presented as controls because this extension does not implement those features.

## Troubleshooting

**The extension does not appear or will not enable**

- Check the running GNOME version with `gnome-shell --version`.
- Confirm that the extension is installed and inspect its status with:

  ```bash
  gnome-extensions info airpods-popup@satria.local
  ```

- After installing manually, log out and sign in again if the extension is not detected by the current GNOME session.

**The battery percentage is missing**

- Confirm that the AirPods are paired and connected.
- Some Bluetooth devices do not expose a battery percentage through BlueZ. In that case, there is no battery value for the extension to display.

**The volume sliders or AirPods output option are missing**

- Check that PipeWire/WirePlumber is running and that `wpctl` is installed.
- Verify that the AirPods sink is visible in the system audio devices.

When reporting a problem, include your distribution, `gnome-shell --version`, extension version, and relevant GNOME Shell error messages. Do not include private Bluetooth addresses in public bug reports.

## Packaging for testing

From the project directory, create a GNOME Shell extension bundle with:

```bash
mkdir -p "$HOME/Downloads"
gnome-extensions pack --force --out-dir="$HOME/Downloads" .
```

The resulting `.shell-extension.zip` can be installed with the ZIP instructions above or uploaded through the GNOME Extensions developer interface.

## License and attribution

The AirPods Popup extension code is licensed under **GPL-3.0**. Bundled Liquid Glass renderer components and shaders retain their upstream **MIT** license and attribution. See [`LICENSE`](LICENSE), [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), and [`third-party/liquid-glass-LICENSE.txt`](third-party/liquid-glass-LICENSE.txt) for details.

## Links

- [Install AirPods Popup](https://extensions.gnome.org/extension/12057/airpods-popup/)
- [GitHub repository](https://github.com/F4nnnnn/airpods-popup-gnome)
- [Report a bug](https://github.com/F4nnnnn/airpods-popup-gnome/issues)
