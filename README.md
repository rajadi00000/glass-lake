# Glass Lake

First-person ice skating on a frozen mountain lake. There's no goal and no score. You glide, carve lines into the ice, and change the time of day.

Built with [three.js](https://threejs.org) and [Vite](https://vitejs.dev) in vanilla JS. It uses no model files: the terrain, trees, sky, aurora and ice are all generated in code.

## Run

```bash
npm install
npm run dev
```

## Controls

| Action | Keyboard | Mouse / touch |
| --- | --- | --- |
| Skate (each push is a stride) | `W` / `↑` / `Space` | hold down |
| Turn | `A` `D` / `←` `→` | move left / right while holding |
| Stop (scrape) | `S` / `↓` | — |
| Look up / down | `R` / `F` | drag down to look up (grab the sky), or scroll |
| Change scene | `1`–`6` | click the scene names |
| Change music | `M` | **Music** menu, top right |

Your blades leave marks in the ice. Turn around to see the trail you carved.

## Scenes

Morning · Sunset · Dusk · Night · Snowy night · Aurora. Switching between them blends the sky, light, fog and ice over a few seconds.

## Graphics

Open the **Graphics** menu (top right) to pick a quality level and a frame-rate cap. Both choices are remembered.

| | Low | Medium | High |
| --- | --- | --- | --- |
| Max pixel ratio | 1 | 1.5 | 2 |
| MSAA (scene / reflection) | off / off | 2× / off | 4× / 4× |
| Shadows | off | 2048² | 4096² |
| Reflection resolution | 30% | 40% | 50% |
| SSAO · god rays · bloom | — · — · — | ✓ · ✓ · ✓ | ✓ · ✓ · ✓ (more samples) |
| Depth of field | — | — | ✓ |
| Tree detail · distant forest | simple · 35% | full · 70% | full · 100% |
| Aurora ray-march steps · snowflakes | 14 · 3k | 22 · 6k | 32 · 9k |

- **Auto** (the default) picks a starting level from the GPU name and device memory. If frames keep running more than 20% over the cap, it first lowers the render resolution (down to 70%), then drops a level. It never raises quality by itself; choose Auto again to reset it.
- **30 / 60 fps** caps rendering at that rate on any display, including 120/144 Hz ones; skating speed is the same at both. Devices detected as low-end start at 30.

## Sound

Sound is on by default. Browsers only allow audio after you interact with the page, so it starts with your first click, tap or key press. The **Sound** button turns it off.

Everything you hear is synthesised live with the Web Audio API:
- **Skating:** blade hiss that follows your speed, and a scrape when you brake.
- **Weather:** wind that changes with each scene.
- **Ice and birds:** the "singing" sound frozen lakes make, and chickadees in the morning.

### Music

Pick a track from the **Music** menu, or press `M` to cycle through them. Your choice is remembered.

| Track | What it is |
| --- | --- |
| **Air** (default) | a soft, high pad that drifts through four chords |
| Music box | a slow, wandering tune on steel tines |
| Piano | rolled chords and an unhurried felt-piano melody |
| Harp | rippling arpeggios |
| None | just the lake |

All tracks follow the same chord clock, so switching crossfades without clashing.

## How it works

- **Mirror ice:** a `Reflector` with a custom shader. It adds slight wobble, a fresnel effect, frost, Voronoi cracks and a snowy shore blend.
- **Skate marks:** drawn every frame into a 2048² render target that is laid over the lake.
- **Sky:** a single shader that draws the gradient, sun or moon, stars and clouds.
- **Aurora:** ray-marched in that same sky shader through a thin glowing layer 100–300 km up. Sweeping, swirling ribbons are drawn on a map of that layer; each lights up from a crisp lower edge and fades upward through green into oxygen's crimson, broken into fine vertical rays. Looking straight up, perspective makes the rays converge into a corona.
- **Mountains:** domain-warped ridged noise for the crests plus slope-damped ("eroded") fbm for gullies and smooth valleys, on a polar grid densest at the shore. Snow clings to gentle slopes and fills hollows; steep faces and wind-scoured crests show banded rock with a triplanar granite texture.
- **Trees:** about 1,400 spruces in three generated variants: ragged whorls of drooping branches with snow on top. Beyond them, 6,000 low-poly trees cover the lower mountain slopes up to a noisy tree line, avoiding cliffs.
- **Rocks:** fractured granite boulders along the shore, with a clearcoat layer of ice glaze that thins out where snow settles on top.

## Rendering

- **PBR materials and textures:** snow and granite use procedural, tileable albedo, normal and roughness maps. Colour maps are sRGB and data maps are linear. All of them are mipmapped with maximum anisotropic filtering.
- **Image-based lighting:** the live sky is captured as an HDR cube map and prefiltered with `PMREMGenerator`. It is re-captured while scenes blend, so the aurora really does light the snow green.
- **Soft shadows:** a 4096² PCF shadow map follows the skater and is snapped to texels so it doesn't shimmer. It fades out for a sun below the horizon and softens under cloud. The ice shader samples it too, darkening the frost and the ice beneath it but not the mirror reflection.
- **Grounding:** contact occlusion is baked under every tree and rock, and screen-space ambient occlusion (SSAO) is reconstructed from the scene depth.
- **Post-processing** (`src/post.js`): 4× MSAA HDR scene pass → SSAO + god rays (radial blur of the sky near the sun) → depth of field with a slow autofocus → subtle bloom → ACES tone mapping and sRGB output → film grain and vignette. The grain holds still when *reduce motion* is on.
- **Lights** use physical units (three.js's default since r155). The pixel ratio is capped at 2.

## Publish to GitHub Pages

1. Create a repo (for example `glass-lake`) and push this folder to `main`.
2. In the repo, go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. `.github/workflows/deploy.yml` builds and deploys on every push to `main`.

The site will be at `https://<your-user>.github.io/glass-lake/`.
