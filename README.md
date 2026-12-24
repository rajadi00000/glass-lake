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
- **Terrain and trees:** terrain comes from value noise on a polar grid, densest at the shore. About 1,100 instanced pines are placed by a noise mask.

## Publish to GitHub Pages

1. Create a repo (for example `glass-lake`) and push this folder to `main`.
2. In the repo, go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. `.github/workflows/deploy.yml` builds and deploys on every push to `main`.

The site will be at `https://<your-user>.github.io/glass-lake/`.
