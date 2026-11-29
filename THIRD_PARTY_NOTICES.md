# Third-party notices

## Liquid Glass renderer

The shader-based backdrop renderer bundled in `glass/` and the fragment shaders in `shaders/` are adapted from the **Liquid Glass** GNOME Shell extension by Ryosuke Watanabe.

- Upstream project: https://github.com/ryohsuke1231/liquid-glass
- Upstream license: MIT
- Upstream copyright: Copyright (c) 2026 Ryosuke Watanabe
- Original components used: `BackdropGlass`, `GlassActor`, `GlassRenderer`, `BlurRenderer`, `ShaderPipelines`, the stage backdrop copier/relay system, support helpers, and `downsample.frag`, `upsample.frag`, `glass.frag`.
- Adaptation: bundled the rendering modules and shaders locally; created an AirPods-specific glass actor, material values, screen geometry and animation lifecycle. The original extension's unrelated UI/features/settings are not included.
- License text: `third-party/liquid-glass-LICENSE.txt`.

The AirPods Popup extension code remains under GPL-3.0 as stated in `LICENSE`. The included Liquid Glass components retain their MIT notice.
