# WebRealm

Build HTML apps and playable 2D or 3D browser games with [AICode](https://github.com/abdullah-ceferli/AiCode). One Rust executable includes the server, AICode 2.0 runtime, browser module and four editable starters.

[Release history and roadmap through v2.0](WebRealm%20Updates.html) · Download the HTML file and open it locally for the interactive version.

![WebRealm 1.0 driving in the separate Bakı city game](docs/city.webp)

## WebRealm 1.0

Use the [AICode city API](docs/API.md) to combine a map, viewpoints, a vehicle, local traffic, a walking character and an optional multiplayer room. The v0.9 graphics controls in the info menu offer **Auto**, **Performance** and **High detail**. See the API guide for measured results and device limits.

The included `baku` starter is the offline 1 km² pilot. The separate **Bakı** game uses the same host and a 53 MB city atlas covering all 12 districts. Start it with `WebRealm dev ../Baku --port 8084` when the game is installed beside this checkout. Open **Map** to visit a district, choose **Full map** to see the whole region or press **N** to plan a drive or walk. The server loads the archive once. The browser requests nearby streets as you travel.

![Bakı city map in WebRealm](docs/network.webp)

Map imagery © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. The city game supplements mapped buildings with [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints) under [CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/). The game directory holds the city map, converter and notices. The engine download includes only the pilot data.

## Install from GitHub

Use a current stable Rust toolchain with Cargo, Git and a C compiler for bundled SQLite. Cargo fetches WebRealm and the pinned AICode revision on the first install.

```sh
cargo install --locked --git https://github.com/abdullah-ceferli/WebRealm---AiCode.git --bin WebRealm
WebRealm --version
WebRealm demo
```

From a clone, use `cargo install --locked --path . --bin WebRealm`. Make sure Cargo's bin directory is on your PATH. For a Windows GNU toolchain use `cargo +stable-x86_64-pc-windows-gnu install --locked --path . --bin WebRealm`. If you already have the Windows package, extract it and run `.\WebRealm.exe demo` from PowerShell. No separate AICode install, Node server or CDN is needed at runtime.

Open the printed URL, usually <http://127.0.0.1:8080/>. Press Ctrl+C to stop. For a free port use `WebRealm demo --port 0`.

## Drive through central Bakı

```sh
WebRealm demo --template baku
WebRealm terra generate baku --size 1km --out my-baku
WebRealm check my-baku
WebRealm dev my-baku
```

Run the first command for an instant preview. Stop it with Ctrl+C before running the remaining commands. `WebRealm new my-baku --template baku` creates the same standalone starter. Its [main.ai](engine/baku.ai) sets the map, player, sunlight and eight viewpoints. A `view X Z YAW PITCH AERIAL_YAW "Name"` line uses metres east and north of the centre and angles in radians. The first view is the starting point.

Choose **Drive** or press **V**. A lane near the current viewpoint becomes the starting spot. W accelerates, A/D steer and S brakes. Hold S after stopping to reverse. Space stops the car without reversing. Use the arrow keys as an alternative to WASD. Press C for a second camera distance and R to reset on the road near the selected viewpoint. Drag the camera to look around. On a touchscreen hold the steering and pedal arrows together.

To start in Drive, change the last word of the vehicle line in your generated `main.ai` to `true`.

```text
vehicle "#fa5824" 126 6.8 12 true
```

The parameters are a hex paint colour, top speed in km/h (10–200), acceleration in m/s² (1–15), braking in m/s² (2–25) and a boolean for starting in Drive. The simulation uses a fixed 120 Hz step with bounded catch-up. It checks a rotated rectangle against mapped buildings, water, the district boundary and generated trees, lamps and benches. Going off-road slows the car. Low kerbs can be crossed. A collision stops the vehicle and allows you to back away. NPCs slow down for obstacles and crossing pedestrians. Crash damage and traffic signal rules remain outside this release.

![Street view in WebRealm Terra](docs/baku.webp)

Choose Street for walking. Press C to switch between first-person and follow cameras. Use WASD or arrow keys to move, drag to look, choose Aerial and use Q/E or the wheel for height. The map has numbered jump points. Use the arrows by the place name to switch viewpoints. Press R to reset, H to hide controls or F to save a PNG. On touchscreens drag on the left to move and on the right to look. A 2D map remains available without WebGL.

### Traffic and routes · v0.6

![Driving directions to Xəqani bağı](docs/routes.webp)

**N** opens Route. Choose Drive or Walk, select one of the eight viewpoints on the map or in the list, then start. The next turn and remaining distance track your movement. The map and radar draw the route. A gap beside a pin tells you how far the destination lies from the nearest connected road or path. Use × to end guidance.

Add `traffic 24 40 606` to a one-file city for up to 24 cars, 40 walkers and a repeatable seed. Set either count to zero to disable that group. Limits are 48 and 96, reduced to 14 and 24 on compact devices. The last argument is a whole number from 0 to 4294967295. The info panel can hide local traffic and turn off its collisions. This is a local simulation. Imported roads with `oneway=yes` or `-1` preserve direction. The included extract lacks these tags, so roads are treated as two-way. The router connects ways only at shared vertices.

### On foot · v0.7

![The walking character beside the parked coupe](docs/walking.webp)

Set `player speed 2.4` and `walker "#ee6636" 5.8` to enable the character. The last value sets running speed in m/s, from walking speed up to 12. Use Shift to run or tap Run. V switches between Drive and Street. The car stays where you park it. Walk back and press E to enter, or choose Drive further away to call it to a nearby lane. E also checks in at a viewpoint once per page session, greets a nearby walker or waves. The touch button shows the available action.

### Shared sessions · v0.8

Add `multiplayer 8` for an optional room with eight places. The range is 2–16 and omitting this line disables the endpoint. Open the same server URL in two tabs, then press **M** or tap the info icon and choose **Join** in each tab. The badge shows your player number, room occupancy and measured round trip. Tap it to leave. For another device, run `WebRealm demo --template baku --lan` on trusted Wi-Fi and open its printed address on both devices.

A single Rust host keeps player positions, movement, waves and parked cars in memory. Clients exchange JSON with `POST /_webrealm/room` up to ten times per second, interpolate nearby positions and retry interrupted connections. The server expires silent players after eight seconds. Remote players are visible on the map and in the scene. They can pass through one another. NPC traffic, collisions, routes and check-ins are local to each device. This mode is for trusted local play. It has no accounts, authoritative physics or public matchmaking.

### District data

Terra builds a local 1 km² district from [OpenStreetMap data and attribution](data/README.md). The snapshot contains 598 building features, 198 roads, 429 paths, crossings and plazas, 16 green areas and a section of the waterfront. Five buildings have height tags and 252 have usable level counts. The remaining 341 use estimated heights. The [Maiden Tower](https://www.icherisheher.gov.az/en/activity/historical-reference) has a custom exterior. Street signs, balconies, shop windows and foliage are procedural. This is an approximate exterior model with a finite boundary.

To use your own local Overpass JSON export with `out geom`, run the command below with its centre coordinates. Supply closed polygon ways and closed outer and inner rings for relations. The input limit is 16 MiB. The converter clips to a 1,000 m square. Review the map credits for your source before distribution.

```sh
WebRealm terra import data/baku.osm.json --center 40.3702,49.8367 --out district
```

The binary `WRC1` district stores local decimetre coordinates, ring boundaries, UTF-8 labels, map identifiers, feature kinds, dimensions and height provenance. The host checks counts, lengths and coordinates before publishing the scene. The renderer builds a static mesh once per load. Street paint and kerbs use separate geometry. The tree and lamp placement checks all nearby road and path segments.

## Use the installed AICode framework

For a multi-file game, keep `src/`, `maps/` and any tools or photos in separate directories. AICode 2.0 installs the [WebRealm package](framework) under `src/aicode-packages/`. WebRealm reads the locked copy and runs `src/main.ai` with the embedded AICode VM. No separate JavaScript or Rust renderer belongs in the game. This setup currently supports a single direct `webrealm` dependency without transitive packages.

The following PowerShell example assumes sibling `AiCode` and `WebRealm---AiCode` checkouts and a new `CityGame` folder. Run it from their common parent.

```powershell
WebRealm new CityGame\maps --template baku
New-Item -ItemType Directory CityGame\src
.\AiCode\aicode.exe init CityGame\src
.\AiCode\aicode.exe add CityGame\src webrealm=../../WebRealm---AiCode/framework
```

Keep `maps/baku.wr` and `maps/MAP-CREDITS.md`. Only the new `src/main.ai` runs in this layout. Save the following example there.

```text
new tour array
push tour call webrealm.view "Neftçilər prospekti" 202.0 -300.0 0.925 0.048 0.925
set pilot call webrealm.player 2.2 2.4 "both"
set scene call webrealm.city "Bakı" "baku.wr" tour pilot 0.92
put scene "vehicle" call webrealm.vehicle "#fa5824" 126.0 6.8 12.0 true
put scene "traffic" call webrealm.traffic 24 40 606
put scene "walker" call webrealm.walker "#ee6636" 5.8
put scene "multiplayer" call webrealm.multiplayer 8
return scene
```

```powershell
.\AiCode\aicode.exe --locked check CityGame\src
WebRealm dev CityGame
```

The v1.0 package also supports `webrealm.explore` to compose all four settings in one call. See [the reusable example](docs/API.md#reusable-starter). An older project without a vehicle field will open in Street mode. Keep `aicode.json`, `aicode.lock` and the installed snapshot together. After editing shared `framework/*.ai`, run `.\AiCode\aicode.exe update CityGame\src webrealm`. Rebuild the central WebRealm executable for changes under `engine/` or `src/` in this repository. `WebRealm build CityGame` packages the selected map, game sources, pins, installed library and host for offline use.

## Fly a world from one AICode file

![Aster Ridge in WebRealm v0.3](docs/ridge.webp)

```sh
WebRealm demo --template world
```

The bundled **Aster Ridge** course has seven gates. Use **W** or **↑** to fly, **A/D** or **←/→** to turn, **S** to reverse, **C** to change camera, **P** to pause and **R** to reset. The glider follows the terrain automatically. Follow the gold diamond on the compass and pass within eight horizontal metres of each gate in order. Click the tile counter to see the cache, detail levels, eviction count and frame interval. Browsers without WebGL use a top-down Canvas map.

On a phone, use `WebRealm demo --template world --lan` on a trusted network. Open the printed address and drag up to fly. Move sideways while holding your finger down to turn. The [Wi-Fi instructions](#play-on-a-phone-or-tablet) below apply to all four starters.

```sh
WebRealm new valley --template world
WebRealm check valley
WebRealm dev valley
```

Edit [main.ai](examples/ridge/main.ai) and refresh the browser. A minimal example follows.

```text
import webrealm
world create "High Valley"
terrain seed 42
terrain size 2048
terrain radius 3
sun intensity 0.86
camera follow player
player spawn 0 0 0
player speed 26
controls keyboard mobile
set span 90
waypoint 0 span "Pine pass"
waypoint 68 170 "The bluff"
game start
```

WebRealm expands these commands into AICode and runs the scene once per load with the embedded AICode 2.0 VM. Use the WebRealm command for this syntax. You can use normal AICode arithmetic, variables, conditions and loops to build the scene. Names starting with `wrscene`, `wrpoint` and `wrview` are reserved by the expansion. Keep `import webrealm` first and `game start` last. Use whole lines for comments.

The engine supplies the HTML, graphics, inputs, flight behaviour and data transport. You only edit `main.ai`. The browser receives a generated scene description and requests nearby binary tiles. This starter supports scene setup and checkpoint routes. For custom per-frame logic, UI or HTTP handlers, use the existing game or web template. A project with a `public/` directory uses the original site format.

| Command | Meaning |
| --- | --- |
| `world create "Title"` | Required world name, up to 40 characters. |
| `terrain size 2048` | Square side in metres, centred at (0,0). Use a multiple of 128 from 512 to 8192. |
| `terrain seed 42`, `terrain relief 1` | Repeatable terrain. Seed is an unsigned 32-bit integer. Relief scales heights from 0 to 3. |
| `terrain radius 3` | Tile radius 1–4. Touch and small displays cap it at 2. |
| `sun intensity 0.86` | Directional lighting from 0 to 2. |
| `camera follow player` | Start behind the player or use `camera overhead`. |
| `player spawn X Y Z` | Use individual numbers or variables. X and Z are metres from the map centre, with two metres of edge clearance. Y adds 0–50 m to the default 13 m flight height. |
| `player speed 26` | Maximum forward speed in metres per second, from 1 to 80. |
| `controls keyboard mobile` | Enable both, or specify just `keyboard` or `mobile`. |
| `waypoint X Z "Name"` | Add up to 64 ordered gates. Omit gates for free flight. |
| `world load "valley.wr"` | Load a local baked heightmap. Set `terrain size` to match. |

### Save a binary map

```sh
WebRealm bake valley --out valley.wr
```

This creates `valley/valley.wr` and refuses to overwrite files. Add `world load "valley.wr"` after `world create` in `valley/main.ai`. The map supplies the terrain heights and seed. Remove that line before generating new terrain from different settings. Use `WebRealm build valley` to bundle the source, selected map and executable. Run `WebRealm serve valley/dist` to serve the bundle.

The default 2,048 m world has 1,024 tiles. The host calculates samples on demand or reads from a validated, memory-resident map. The browser keeps at most `(2 × radius + 1)²` tiles, with 4, 8 and 16 m mesh spacing depending on distance. Shared edge samples keep neighbouring tiles aligned. The tile counter measures height arrays and packed geometry only, excluding GPU buffers and browser overhead.

A `.wr` file here stores heights only. The 16-byte header contains ASCII `WRH1` and three little-endian 32-bit unsigned integers for side length, seed and sample spacing (4 m). The remaining samples are signed little-endian 16-bit heights in sixteenths of a metre, increasing X first, then Z, including both boundaries. Browser tile replies use `WRT1` with signed tile X and Z, 16 cells per side, and 17 × 17 height samples. Each tile payload is 594 bytes.

## Play on a phone or tablet

Connect both devices to the same trusted Wi-Fi. Run this command on the computer and open the printed HTTP address in the phone browser. Keep the terminal open while you play. Press Ctrl+C on the computer to stop sharing.

```sh
WebRealm demo --lan
```

The computer runs the AICode handlers. The phone renders the game and sends requests to that computer. Drag across the course to steer. Tap the camera icon in 3D for a higher view. You can rotate the screen during a race and select 2D for a lighter workload. The demo falls back to Canvas if WebGL is unavailable or the browser loses its graphics context.

Use `WebRealm dev my-game --lan` or `WebRealm serve my-game/dist --lan` for another project. If a VPN or a second adapter selects the wrong network, supply the computer's private Wi-Fi IPv4 address, for example `WebRealm demo --lan=192.168.1.25`. The host listens on that single address. Guest Wi-Fi isolation or a firewall may block incoming connections. The server does not change firewall settings.

**Use LAN mode only on a trusted network.** Anyone who can reach the address can use the app and call its APIs. HTTP is unencrypted. Avoid exposing sensitive projects or databases. Without `--lan` the server listens on the computer's loopback address only.

## Create a game

![Sunwake in WebRealm's 3D view](docs/sunwake.png)

```sh
WebRealm new my-game
WebRealm check my-game
WebRealm dev my-game
```

Sunwake is a single-player hovercraft race. Use **A/D**, **←/→** or drag to steer. Collect cyan crystals, avoid striped buoys and reach the finish before losing three hull segments. Switch between 2D and 3D during a run. Press **C** to switch between Chase and High cameras in 3D, **P** to pause or resume and **F** for fullscreen. Browsers without WebGL start in the Canvas view.

- Edit [api/course.ai](examples/sunwake/api/course.ai) to change the course, hull, distance, crystal bonus or the sun’s direction, strength and ambient light. Lane numbers range from −2 to 2.
- [api/finish.ai](examples/sunwake/api/finish.ai) validates distance and crystal counts and calculates points. The client submits these counts. This demo is for local play, without competitive score verification. Personal bests stay in the browser for that origin.
- [public/game.js](examples/sunwake/public/game.js) runs steering, collisions, the fixed-step loop and UI. [public/ocean.js](examples/sunwake/public/ocean.js) draws the scene from the same state in either view.

## Create an HTML app

```sh
WebRealm new hello --template web
WebRealm dev hello --port 8090
```

Edit `public/index.html`, `public/style.css` or `api/greet.ai`. Refresh the page to reload the project in development mode. If compilation fails, the page shows the error and the last valid routes remain active.

A web or game project uses top-level `.ai` modules under `api/` and a route table in `api/routes.json`.

```json
{"routes":{"GET /api/hello/:name":"greet"}}
```

```text
json req
set name as str get get req "params" "name"
new result object
put result "message" cat "Hello, " name
return result
```

Import the browser runtime from your own JS module. Call the same-origin handler without needing a separate frontend server.

```js
import { api } from '/webrealm.js';
const { message } = await api('/api/hello/Ada');
document.querySelector('output').textContent = message;
```

Use `api('/api/finish', {distance: 100, gems: 1})` for a JSON POST. HTTP errors include `status` and `body`. The optional third argument accepts `method` and `signal`. AICode route chains support middleware, path parameters, query values and JSON request bodies. See the [AICode protocol](https://github.com/abdullah-ceferli/AiCode/blob/60efb85dfc9bbc0c66a86f8feab0500837600dc3/PROTOCOL.md).

## Browser engine

| Export | Use |
| --- | --- |
| `new Loop(update, draw, hz = 60)` | Call `start()` and `stop()`. Update receives seconds per tick. Draw receives the interpolation fraction and elapsed seconds. |
| `new Controls(element)` | Read `axis` from −1 to 1, `keys` or a normalized `pointer`. Call `dispose()` when a scene ends. |
| `new Surface(canvas)` | Resize for high DPI, draw via `ctx` or call `sprite(image,x,y,w,h,angle)` with radians. |
| `new Camera(options)` | Set `x,y,z`, `yaw,pitch,roll` in radians, `near,far`, `focal,horizon` and `fog,fogColor`. Aim with `camera.lookAt(x,y,z)`. |
| `new Geometry()` | Build triangles once, keep the result of `pack()` and call `mesh.append(data)` with the desired material each frame. |
| `new Mesh(canvas)` | WebGL triangle batching. Call `resize`, then `begin({x,y,z,focal,horizon,fog})`, `tri`, `quad` or `box` and `end()`. Positive Z points forward. Colors are 0xRRGGBB. |
| `overlap(x,z,r,bx,bz,br)` | Test two discs on a plane. |
| `clamp`, `mix`, `random(seed)` | Bound a value, interpolate or build a repeatable random stream. |

### Draw a lit scene

```js
import { Camera, Mesh } from '/webrealm.js';
const canvas = document.querySelector('canvas');
const mesh = new Mesh(canvas);
const camera = new Camera({ y: 3, z: -5 }).lookAt(0, 1, 0);
mesh.resize(canvas.clientWidth, canvas.clientHeight);
mesh.begin(camera, {
  direction: [-1, 2, 1], color: 0xffecd0, strength: 0.7, ambient: 0.45,
  shadow: { y: 0, color: 0x11132e, opacity: 0.4 }
});
mesh.box(0, 1, 0, 2, 2, 2, 0xe27f50);
mesh.end();
```

- For a static environment with moving objects, call `mesh.retain()` once after building the environment. On each frame call `mesh.begin(camera, light)`, `mesh.replay(false)` for the baked environment, emit the moving geometry, then call `mesh.drawActors()`. Set `{stencil:true}` in the Mesh constructor to keep overlapping projected shadows uniform. A regular `mesh.end()` switches back to streaming the whole scene.
- The sun vector points **toward** the light. Omitting the second argument keeps v0.1 unlit colors. A shadow projects the silhouette onto a flat horizontal plane. Place the transparent WebGL canvas over a background or a 2D surface, as in Sunwake. This effect does not simulate shadows across arbitrary terrain.
- Load a map once with `const map = mesh.texture(imageOrCanvas)`. After `begin`, call `mesh.material({ map, lit: true, cast: false })` before drawing textured shapes. Call `mesh.material()` to reset. Faces with texture alpha below 0.5 are discarded. Group shapes by material to reduce draw calls.
- `quad(a,b,c,d,color,uvs)` accepts four `[u,v]` pairs, starting at the top left by default. `tri` takes three optional UV pairs after the color. Repeating maps need power-of-two dimensions and `mesh.texture(source,{repeat:true})`. Keep the source available for WebGL restoration. Call `mesh.release(map)` after its last frame.
- `Controls` captures the primary pointer and disables panning on its target until `dispose()`. For games give the play surface a CSS size and resize the renderer as the viewport changes. Sunwake limits pixel density on touch devices. `Mesh.resize` budgets about three million pixels.

## Build and serve

```sh
WebRealm build my-game
WebRealm serve my-game/dist --port 8081
```

The new `dist` directory contains the current platform's executable, public assets and AICode sources. It can be moved to another compatible machine. From inside it run `.\WebRealm.exe serve` on Windows or `./WebRealm serve` on Linux. Choose `--out FOLDER` to write to another new directory. Both `new` and `build` refuse existing destinations.

The host supports local HTTP and same-origin browser requests. It has no public hosting, TLS, authentication or WebSocket layer. Scripts and styles belong in separate files. Only supported assets in `public/` are served. Keep secrets and databases outside that directory. Project limits are 64 MiB and 2,048 files, with 1 MiB per API file. Keep `/webrealm.js` and `/api/` reserved.

SQLite access is disabled until you grant it for a trusted app, for example `WebRealm dev my-game --db scores.db`. The database is relative to the working directory and is excluded from builds. The server supports self-contained AICode modules in `api/`. This release does not resolve package manifests in that directory.

## Verify a checkout

```sh
cargo fmt --all -- --check
cargo test --locked --release
cargo clippy --release --all-targets --locked -- -D warnings
cargo build --release --locked
node --test tests/driving.mjs tests/traffic.mjs
node tests/browser.cjs
node tests/profile.cjs
```

The browser check uses Node 22+ and Chrome with a fresh test profile under `target/`. Set `WEBREALM_CHROME` to the Chrome executable when it is outside the standard Windows install path. The driving tests cover steering, braking, reverse, collisions, lane placement and camera clearance. The browser test exercises driving with keyboard and multi-touch controls, measures fixture clearance, checks the eight city viewpoints and photo export, checks rendered pixels, emulates phone touch and rotation in Chrome, exercises all four starters, checks binary terrain streaming and tile eviction and writes screenshots under `target/`. The district checks cover both networks across all viewpoint pairs, traffic, walking, parking and a second browser tab with induced latency and offline recovery. Physical Android and iOS device checks are separate.
