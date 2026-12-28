# WebRealm 1.0 · City API

WebRealm runs the project's `src/main.ai` using the AICode 2.0 VM. It validates the returned scene, opens the selected map and serves a browser simulation. Editing a game only requires its files, a compatible host and the pinned package snapshot. Install and build instructions are in the [README](../README.md).

## Stable 1.x surface

The following package calls, the `check`, `dev`, `build` and `serve` workflows, and loading existing WRC1 and WRA1 maps form the compatibility surface for 1.x. New optional fields may be added. Keep the executable, package manifest, lock and package snapshot together. Renderer internals, test hooks, network messages and archive encoders can change. Older scenes assembled with individual `put` calls remain supported.

Each row lists positional arguments to `call webrealm.<function>`. Distances use metres in a local plane. Positive x is east, positive z is north. Angles are radians.

| Function | Arguments in order | Result and bounds |
| --- | --- | --- |
| `view` | title, x, z, yaw, pitch, aerial yaw | Named viewpoint. Yaw and aerial yaw within ±2π, pitch within ±1.4. WRC1 coordinates within ±498 m. WRA1 coordinates within ±131,070 m in an indexed cell. |
| `player` | height, speed, controls | Camera and input. Height 1.7–10, speed 1–80, controls `"both"`, `"keyboard"` or `"mobile"`. |
| `city` | title, map filename, views, player, sunlight | Base scene. Titles have 1–40 characters. Supply 1–64 views, first is spawn. Sunlight 0–2. A local `.wr` filename uses letters, numbers, hyphens or underscores. |
| `vehicle` | paint, limit, acceleration, braking, start | #RRGGBB, 10–200 km/h, 1–15 and 2–25 m/s². `true` starts in Drive. |
| `traffic` | cars, walkers, seed | 0–48 cars, 0–96 pedestrians and a 32-bit unsigned seed. Compact displays cap these budgets further. |
| `walker` | jacket, running speed | #RRGGBB and 1–12 m/s. |
| `multiplayer` | capacity | 2–16 participants. Joining is opt-in on the local server. |
| `explore` | base, vehicle, traffic, walker, capacity | A complete playable scene. Pass the result of `city` as base. The helper adds the four settings to a local copy. |

### Reusable starter

Save this as `src/main.ai` in a project with the installed framework and the central pilot at `maps/baku.wr`. Other modules may return individual settings as in the separate Bakı game.

```text
new stops array
push stops call webrealm.view "Neftçilər prospekti" 202.0 -300.0 0.925 0.048 0.925
set pilot call webrealm.player 2.2 2.4 "both"
set base call webrealm.city "Bakı" "baku.wr" stops pilot 0.92
set car call webrealm.vehicle "#fa5824" 126.0 6.8 12.0 true
set actors call webrealm.traffic 24 40 606
set person call webrealm.walker "#ee6636" 5.8
return call webrealm.explore base car actors person call webrealm.multiplayer 8
```

With the city project, change the filename to `baku-city.wr` and keep `maps/MAP-CREDITS.md` beside it. Check edited views with `WebRealm check .`. A valid cell may still have no suitable road for the vehicle. Select a point on a street for a driving spawn.

## Streaming and rendering

The standalone pilot uses WRC1. A WRA1 file holds a directory, overview, tagged transport graph and indexed WRT1 cells. The server checks the directory, tile coordinates and graph references at load. It holds the local archive and serves slices. For large maps the browser fetches 384 m cells in a 3×3 area plus 16 simplified neighbours. Moving one cell horizontally or vertically retires three full-detail groups. Distant teleports replace the window. The checks bound cell count. Memory in bytes varies with street and building density.

The planner loads the WRG1 graph on demand. It searches directed edges by travel mode and can finish near a destination when buildings or disconnected streets prevent a direct arrival. Pedestrians, traffic and collisions are local. Multiplayer synchronizes player positions, cars and gestures. Maps model exteriors on a flat grid. Missing tags, overpasses and tunnels can produce inaccurate routes. Use the map for gameplay only.

On custom WebGL pages, use `mesh.retain(true)` to index static triangles by position. Replay them between `mesh.begin` and `mesh.drawActors`. Calling `mesh.retain()` still records the original single group. In the city, **Auto** adjusts scene resolution every 45 measured frames, between 68% and 100% of the device budget. **Performance** uses 70% and skips projected actor shadows. **High detail** extends the street draw distance. The interface stays at the normal resolution. A browser can save its selection locally.

## Reproduce the measurements

Use Node 22+, Chrome and a release build. Set `WEBREALM_CHROME` if the executable is outside Chrome's default Windows location. Run from the WebRealm checkout.

```powershell
node tests/browser.cjs
$env:WR_FRAMES="40"
node tests/profile.cjs
$env:WR_FRAMES="900"
$env:WR_PROFILES="desktop"
node tests/profile.cjs
```

The pilot comparison used 40 frame intervals after selecting Drive. Each run held W for the sample, so travel distances differed. Times are milliseconds. Memory is JS heap plus backing storage after garbage collection, excluding graphics memory. Chrome used SwiftShader software rendering. The portrait profiles emulate dimensions and touch input in Chrome. Hardware Android and iOS performance remains unverified.

| Pilot profile | Ready 0.8 → 0.9 | Median frame | 95th percentile | End MiB |
| --- | ---: | ---: | ---: | ---: |
| 1280×720 | 5841 → 5415 | 90.4 → 55.5 | 187.5 → 152.9 | 70 → 70 |
| 412×915 DPR 2 | 3827 → 3598 | 76.4 → 34.7 | 326.4 → 333.3 | 69 → 54 |
| 390×844 DPR 2 | 3801 → 3769 | 76.3 → 27.8 | 319.3 → 284.7 | 69 → 53 |

The 412-pixel profile showed slightly slower long frames despite a faster median. A separate desktop run at 900 intervals measured 70 MiB at both endpoints, a median of 27.8 ms and a 95th percentile of 48.6 ms. These short samples do not establish a frame-rate guarantee.

### Optional full-city checks

These use the separate Bakı project with its original eight viewpoints followed by its 12 district arrivals. Run in a fresh PowerShell session. The starter in this repository includes only the 1 km² pilot.

```powershell
node tests/atlas.cjs ../Baku
node tests/atlas-routes.mjs ../Baku/maps/baku-city.wr
$env:WR_PROJECT="../Baku"
$env:WR_FRAMES="80"
node tests/profile.cjs
```

The browser test visits every district, requests a route, crosses a tile boundary in Aerial, checks the geometry window and captures phone views. The route test computes every directed pair between the starting point and district pins in both modes. These checks verify connectivity and loading. Individual roads still require driving tests.

The full city took 6.09 s, 5.60 s and 4.91 s to reach the ready state in separate 80-frame samples at the same three viewport sizes. Median intervals were 69.5, 34.7 and 34.7 ms. The 95th percentiles were 201.4, 395.8 and 354.2 ms. End memory was 64, 54 and 54 MiB. The runs measured the initial drive before opening the planner. Large frame spikes remain visible, especially in the emulated mobile profiles.
