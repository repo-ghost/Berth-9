<p align="center">
  <img src="public/logo.svg" width="440" alt="Berth 9" />
</p>

<p align="center">
  <a href="https://github.com/repo-ghost/Berth-9/actions/workflows/pages.yml"><img src="https://github.com/repo-ghost/Berth-9/actions/workflows/pages.yml/badge.svg" alt="Deploy status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache 2.0" /></a>
</p>

Hold the container terminal from dusk to dawn. Every hour, more of them come.

Berth 9 is a first-person shooter that runs entirely in the browser. You're one person, a yard full of containers, and a night shift that goes wrong. Clear a level, take an upgrade, and survive the next hour. Then the next. There's no story mode and no fetch quests — just waves, cover, and whatever's left in the magazine.

**Play it here:** https://repo-ghost.github.io/Berth-9/

It works with mouse and keyboard, and on phones too (touch controls, landscape recommended). Any current Chrome, Edge, Firefox, or Safari with WebGL 2 turned on will run it.

<img src="screenshot/screenshot_1.png" width="100%" alt="Dusk over the container yard, carbine raised, cranes against the sunset" />

## The night shift

Five levels, one timeline. Pick a level in the menu and the whole port relights behind it.

- **18:40 — Last Light.** Dusk over the terminal. A few riflemen, spread thin.
- **21:15 — Floodlights.** Full dark, mast lights on. Rushers close in fast with shotguns.
- **00:30 — Blackout.** They cut the power. Night vision on, watch for lasers.
- **03:10 — Squall.** The storm lands. Marksmen take the long lanes — look for the glint.
- **05:50 — First Light.** Fog off the water. Everyone left is coming, and some wear plate.

Survive dawn and the overtime levels keep coming: same yard, more of them, quicker and better armoured.

| ![A rifleman crossing the lane between the container stacks](screenshot/screenshot_2.png) | ![Night, floodlit yard with a trailer and a rusher crossing](screenshot/screenshot_3.png) |
| --- | --- |
| A rifleman crossing the lane. | Floodlights level: full dark, mast lights on. |
| ![A marksman's laser cutting across the yard at night](screenshot/screenshot_4.png) | ![Fog rolling through the yard at dawn, blood spattered at the screen edges](screenshot/screenshot_5.png) |
| That laser is a marksman lining you up. | First Light: fog off the water, and you've been hit. |

## What's in the game

- **Two guns** — the Kessary K4 carbine (auto) and the Kessary P2 pistol (semi-auto, infinite reserve, so you're never fully stuck). Plus frags, a melee, and an air strike you can call in once you've chained enough kills.
- **Explosive barrels.** Shoot them. Chain them.
- **Four kinds of enemy.** Riflemen hold mid-range and fire in bursts. Rushers sprint straight at you with shotguns. Marksmen sit way back and take their time. Heavies wear plate, carry a lot of ammo, and don't go down easy.
- They pathfind around the containers, react before they shoot, and if you camp in one spot too long they'll start tossing frags at your position.
- **Upgrades between levels.** Bigger mags, body armour, heavy rounds, faster reloads, a grenade pouch, lighter boots, a quicker air-strike radio — eight tracks, a few ranks each. Pick one per level.
- Scoreboards are local: your best score and furthest level live in the browser, like they used to.

## Controls

| | |
| --- | --- |
| Move | `W` `A` `S` `D` |
| Look | Mouse |
| Fire / Aim | Left click / Right click |
| Sprint | `Shift` |
| Jump or climb | `Space` |
| Crouch — or slide while sprinting | `C` |
| Reload | `R` |
| Change weapon | `Q`, `1`, `2` |
| Throw frag | `G` |
| Melee | `V` |
| Air strike (when ready) | `X` |
| Night vision | `N` |
| Pause | `Esc`, `P` |

No mouse? Arrow keys look, `F` or `Enter` fires, `E` toggles aim. Aiming gets a little help.

On touch: left thumb moves (push it all the way up to sprint), drag on the right side to look, and your thumb can keep turning the view while you hold fire. On Android the game goes fullscreen and locks to landscape on your first tap; iPhone Safari doesn't allow any site to do that, so rotate the phone yourself.

## Running it locally

```
npm install
npm run dev
```

`npm run build` produces the `dist/` folder. It's a single HTML file (plus the favicon, logo, and touch icon), which is exactly what's deployed — this repo's GitHub Pages site is built by the workflow in `.github/workflows/pages.yml` on every push to `main`.

One thing to know: changing graphics quality in Settings rebuilds the game world, so expect a short reload. That's how the textures are made.

## How it's built

React for the menus and HUD, Three.js (WebGL 2) for everything in the yard, Tailwind for styling. The game itself is custom code in `src/game/` — physics, navigation, soldier animation, and procedural audio all written for this project.

Almost nothing is a downloaded asset. The soldiers, containers, cranes, textures, and every sound — gunshots, footsteps on metal, thunder, the jet — are generated in code at load time. That's why the whole game fits in one ~1.2 MB file (about 420 KB gzipped) despite having rain, shadows, puddle reflections, and bloom.

WebGL 2 is required. On weaker devices the auto quality setting steps things down (resolution first, then reflections and anti-aliasing) to keep the frame rate steady.

## License

Apache 2.0 — see [LICENSE](LICENSE).
