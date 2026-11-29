# AirPods Popup

A macOS-inspired AirPods experience for GNOME Shell. Bring an elegant AirPods indicator, Bluetooth battery status, an interactive Sound menu, and an animated Liquid Glass connection popup to your Linux desktop.

<p align="left">
  <a href="https://extensions.gnome.org/extension/12057/airpods-popup/">
    <img src="https://img.shields.io/badge/GNOME%20Extensions-Install-4A86CF?style=for-the-badge&logo=gnome&logoColor=white" alt="Get it on GNOME Extensions">
  </a>
  <img src="https://img.shields.io/badge/GNOME%20Shell-50-4A86CF?logo=gnome&logoColor=white" alt="GNOME Shell 50">
  <img src="https://img.shields.io/badge/Version-0.1.27-blue" alt="Version 0.1.27">
</p>

![AirPods Popup GNOME Sound Menu](screenshots/Screenshot%20From%202026-11-29%2019-58-43.png)

## Features

- **macOS-inspired Sound menu** — A clean GNOME panel menu with audio controls and AirPods information.
- **AirPods panel indicator** — A compact standalone AirPods icon with a live battery percentage.
- **Bluetooth integration** — Monitor connection status and connect or disconnect your AirPods.
- **Battery indicator** — Display the battery percentage reported by BlueZ.
- **Audio controls** — Adjust output and microphone volume through PipeWire and WirePlumber.
- **Audio output selection** — Switch between built-in speakers and the configured AirPods audio sink.
- **Advanced AirPods controls** — Access Listening Mode, Spatialise Stereo, and Conversation Awareness options.
- **Liquid Glass popup** — Animated connection and disconnection notifications with smooth transitions and a glass effect.
- **Extension preferences** — Configure the Bluetooth device address, device name, automatic popup, and battery visibility.
- **Native GNOME integration** — Access the extension preferences and GNOME Sound Settings directly from the menu.

## Preview

### AirPods Connection Popup

<p align="center">
  <img src="screenshots/Screenshot%20From%202026-11-29%2020-00-00.png" width="48%" alt="AirPods connected popup">
  <img src="screenshots/Screenshot%20From%202026-11-29%2019-59-30.png" width="48%" alt="AirPods disconnected popup">
</p>

## Compatibility

| Component | Requirement |
|---|---|
| Desktop Environment | GNOME Shell |
| Supported GNOME Version | 50 |
| Extension UUID | `airpods-popup@satria.local` |
| Bluetooth Service | BlueZ |
| Audio System | PipeWire / WirePlumber |
| Volume Controls | `wpctl` |
| Platform | Linux |

Other GNOME Shell versions may require adjustments.

## Installation

### Option 1 — GNOME Extensions (Recommended)

Install AirPods Popup directly from the official GNOME Extensions website.

<p>
  <a href="https://extensions.gnome.org/extension/12057/airpods-popup/">
    <img src="https://img.shields.io/badge/Install%20AirPods%20Popup-GNOME%20Extensions-4A86CF?style=for-the-badge&logo=gnome&logoColor=white" alt="Install AirPods Popup">
  </a>
</p>

**[Visit AirPods Popup on GNOME Extensions](https://extensions.gnome.org/extension/12057/airpods-popup/)**

### Option 2 — Install from Source

Clone the repository:

```bash
git clone https://github.com/F4nnnnn/airpods-popup-gnome.git
cd airpods-popup-gnome
```

Run the installer:

```bash
chmod +x install.sh
./install.sh
```

The installer copies the extension to your local GNOME extensions directory, compiles its GSettings schema, and enables it.

If GNOME Shell does not immediately recognize the extension, log out and log back in.

## Usage

Access AirPods Popup directly from the GNOME top panel.

Open extension preferences:

```bash
gnome-extensions prefs airpods-popup@satria.local
```

Configure your Bluetooth device address and display name, then connect your AirPods.

### Sound Menu

The Sound menu provides access to:

- Output volume and microphone volume.
- Current audio output and AirPods device.
- AirPods battery information.
- Listening Mode options: Transparency, Adaptive, and Noise Cancellation.
- Spatialise Stereo options: Off and Fixed.
- Conversation Awareness controls.
- Extension preferences and GNOME Sound Settings.

**Note:** Advanced AirPods controls require the compatible `airpods-aap-control.py` helper at `~/.local/bin/airpods-aap-control.py`. This helper is not bundled in this repository. Head Tracked is currently displayed as an unavailable option.

## Terminal Commands

Manage AirPods Popup using the GNOME Extensions CLI:

```bash
# Enable
gnome-extensions enable airpods-popup@satria.local

# Disable
gnome-extensions disable airpods-popup@satria.local

# Open preferences
gnome-extensions prefs airpods-popup@satria.local

# View extension information
gnome-extensions info airpods-popup@satria.local
```

## Uninstallation

```bash
gnome-extensions disable airpods-popup@satria.local
gnome-extensions uninstall airpods-popup@satria.local
```

## Project Structure

```text
airpods-popup-gnome/
├── glass/
│   └── rendering/
├── icons/
├── schemas/
├── screenshots/
├── shaders/
├── third-party/
├── extension.js
├── prefs.js
├── metadata.json
├── stylesheet.css
├── install.sh
├── LICENSE
├── THIRD_PARTY_NOTICES.md
└── README.md
```

## Notes

- Battery information depends on the Bluetooth device exposing a battery percentage through BlueZ.
- Volume controls require PipeWire/WirePlumber and `wpctl`.
- AirPods output selection requires a matching PipeWire sink.
- The Head Tracked spatial audio option is not yet implemented.
- The Liquid Glass renderer and shaders are bundled locally. The extension does not install or modify other GNOME extensions.

## Contributing

Issues, feature requests, and pull requests are welcome.

When reporting a problem, please include:

- GNOME Shell version.
- Linux distribution.
- Extension version.
- Relevant error messages or logs.

## License and Acknowledgments

AirPods Popup's own extension code is licensed under **GPL-3.0**.

Bundled Liquid Glass renderer components and shaders retain their upstream **MIT** license and attribution.

See:

- [`LICENSE`](LICENSE)
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)
- [`third-party/liquid-glass-LICENSE.txt`](third-party/liquid-glass-LICENSE.txt)

---

<p align="center">
  <b>AirPods Popup</b><br>
  Made for GNOME Shell.
</p>
