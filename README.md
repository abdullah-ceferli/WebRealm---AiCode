# WebRealm

Build HTML apps and playable 2D or 3D browser games with [AICode](https://github.com/abdullah-ceferli/AiCode). One Rust executable includes the server, AICode 2.0 runtime, browser module and three editable starters.

[Release history and roadmap through v1.0](WebRealm%20Updates.html) · Download the HTML file and open it locally for the interactive version.

![Aster Ridge in WebRealm v0.3](docs/ridge.webp)

## Install from GitHub

Use a current stable Rust toolchain with Cargo, Git and a C compiler for bundled SQLite. Cargo fetches WebRealm and the pinned AICode revision on the first install.

```sh
cargo install --locked --git https://github.com/abdullah-ceferli/WebRealm---AiCode.git --bin WebRealm
WebRealm --version
WebRealm demo
```

From a clone, use `cargo install --locked --path . --bin WebRealm`. Make sure Cargo's bin directory is on your PATH. For a Windows GNU toolchain use `cargo +stable-x86_64-pc-windows-gnu install --locked --path . --bin WebRealm`. If you already have the Windows package, extract it and run `.\WebRealm.exe demo` from PowerShell. No separate AICode install, Node server or CDN is needed at runtime.

Open the printed URL, usually <http://127.0.0.1:8080/>. Press Ctrl+C to stop. For a free port use `WebRealm demo --port 0`.

## Fly a world from one AICode file

```sh
WebRealm demo --template world
```

The bundled **Aster Ridge** course has seven gates. Use **W** or **↑** to fly, **A/D** or **←/→** to turn, **S** to reverse, **C** to change camera, **P** to pause and **R** to reset. The glider follows the terrain automatically. Follow the gold diamond on the compass and pass within eight horizontal metres of each gate in order. Click the tile counter to see the cache, detail levels, eviction count and frame interval. Browsers without WebGL use a top-down Canvas map.

On a phone, use `WebRealm demo --template world --lan` on a trusted network. Open the printed address and drag up to fly. Move sideways while holding your finger down to turn. The [Wi-Fi instructions](#play-on-a-phone-or-tablet) below apply to all three starters.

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

WebRealm expands these commands into AICode and runs the scene once per load with the embedded AICode 2.0 VM. Use the WebRealm command for this syntax. You can use normal AICode arithmetic, variables, conditions and loops to build the scene. Names starting with `wrscene`, `wrpoint` and `wrpoints` are reserved by the expansion. Keep `import webrealm` first and `game start` last. Use whole lines for comments.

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

The host supports local HTTP and same-origin browser requests. It has no public hosting, multiplayer, TLS, authentication or WebSocket layer. Scripts and styles belong in separate files. Only supported assets in `public/` are served. Keep secrets and databases outside that directory. Project limits are 64 MiB and 2,048 files, with 1 MiB per API file. Keep `/webrealm.js` and `/api/` reserved.

SQLite access is disabled until you grant it for a trusted app, for example `WebRealm dev my-game --db scores.db`. The database is relative to the working directory and is excluded from builds. The server supports self-contained AICode modules in `api/`. This release does not resolve package manifests in that directory.

## Verify a checkout

```sh
cargo fmt --all -- --check
cargo test --locked --release
cargo clippy --release --all-targets --locked -- -D warnings
cargo build --release --locked
node tests/browser.cjs
```

The browser check uses Node 22+ and Chrome with a fresh test profile under `target/`. Set `WEBREALM_CHROME` to the Chrome executable when it is outside the standard Windows install path. The browser test checks rendered pixels, emulates phone touch and rotation in Chrome, exercises all three starters, checks binary terrain streaming and tile eviction and writes screenshots under `target/`. Physical Android and iOS device checks are separate.
