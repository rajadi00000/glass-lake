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
| Change scene | `1`–`6` | click the scene names |

Your blades leave marks in the ice. Turn around to see the trail you carved.

## Scenes

Morning · Sunset · Dusk · Night · Snowy night · Aurora. Switching between them blends the sky, light, fog and ice over a few seconds.

## Sound

Sound starts with your first stride. The button in the top-right corner turns it off.

Everything you hear is synthesised live with the Web Audio API:
- **Skating:** blade hiss that follows your speed, and a scrape when you brake.
- **Weather:** wind that changes with each scene.
- **Music:** a soft high pad.
- **Ice and birds:** the "singing" sound frozen lakes make, and chickadees in the morning.

## How it works

- **Mirror ice:** a `Reflector` with a custom shader. It adds slight wobble, a fresnel effect, frost, Voronoi cracks and a snowy shore blend.
- **Skate marks:** drawn every frame into a 2048² render target that is laid over the lake.
- **Sky:** a single shader that draws the gradient, sun or moon, stars, clouds and a layered aurora curtain.
- **Terrain and trees:** terrain comes from value noise on a polar grid, densest at the shore. About 1,100 instanced pines are placed by a noise mask.

## Publish to GitHub Pages

1. Create a repo (for example `glass-lake`) and push this folder to `main`.
2. In the repo, go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. `.github/workflows/deploy.yml` builds and deploys on every push to `main`.

The site will be at `https://<your-user>.github.io/glass-lake/`.
