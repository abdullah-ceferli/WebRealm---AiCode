# WebRealm

Build HTML apps and playable 2D or 3D browser games with [AICode](https://github.com/abdullah-ceferli/AiCode). One Rust executable includes the server, AICode 2.0 runtime, browser module and two editable starters.

![Sunwake in WebRealm's 3D view](docs/sunwake.png)

## Install from GitHub

Use a current stable Rust toolchain with Cargo, Git and a C compiler for bundled SQLite. Cargo fetches WebRealm and the pinned AICode revision on the first install.

```sh
cargo install --locked --git https://github.com/abdullah-ceferli/WebRealm---AiCode.git --bin WebRealm
WebRealm --version
WebRealm demo
```

From a clone, use `cargo install --locked --path . --bin WebRealm`. Make sure Cargo's bin directory is on your PATH. For a Windows GNU toolchain use `cargo +stable-x86_64-pc-windows-gnu install --locked --path . --bin WebRealm`. If you already have the Windows package, extract it and run `.\WebRealm.exe demo` from PowerShell. No separate AICode install, Node server or CDN is needed at runtime.

Open the printed URL, usually <http://127.0.0.1:8080/>. Press Ctrl+C to stop. For a free port use `WebRealm demo --port 0`.

## Create a game

```sh
WebRealm new my-game
WebRealm check my-game
WebRealm dev my-game
```

Sunwake is a single-player hovercraft race. Use **A/D**, **←/→** or drag to steer. Collect cyan crystals, avoid striped buoys and reach the finish before losing three hull segments. Switch between 2D and 3D during a run. Press **P** to pause or resume and **F** for fullscreen. Browsers without WebGL start in the Canvas view.

- Edit [api/course.ai](examples/sunwake/api/course.ai) to change the course, hull, distance or crystal bonus. Lane numbers range from −2 to 2.
- [api/finish.ai](examples/sunwake/api/finish.ai) validates distance and crystal counts and calculates points. The client submits these counts. This demo is for local play, without competitive score verification. Personal bests stay in the browser for that origin.
- [public/game.js](examples/sunwake/public/game.js) runs steering, collisions, the fixed-step loop and UI. [public/ocean.js](examples/sunwake/public/ocean.js) draws the scene from the same state in either view.

## Create an HTML app

```sh
WebRealm new hello --template web
WebRealm dev hello --port 8090
```

Edit `public/index.html`, `public/style.css` or `api/greet.ai`. Refresh the page to reload the project in development mode. If compilation fails, the page shows the error and the last valid routes remain active.

A project uses top-level `.ai` modules under `api/` and a route table in `api/routes.json`.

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
| `new Mesh(canvas)` | WebGL triangle batching. Call `resize`, then `begin({x,y,z,focal,horizon,fog})`, `tri`, `quad` or `box` and `end()`. Positive Z points forward. Colors are 0xRRGGBB. |
| `overlap(x,z,r,bx,bz,br)` | Test two discs on a plane. |
| `clamp`, `mix`, `random(seed)` | Bound a value, interpolate or build a repeatable random stream. |

## Build and serve

```sh
WebRealm build my-game
WebRealm serve my-game/dist --port 8081
```

The new `dist` directory contains the current platform's executable, public assets and AICode sources. It can be moved to another compatible machine. From inside it run `.\WebRealm.exe serve` on Windows or `./WebRealm serve` on Linux. Choose `--out FOLDER` to write to another new directory. Both `new` and `build` refuse existing destinations.

The host binds only to IPv4 loopback. It supports local HTTP and same-origin browser requests. It has no public hosting, multiplayer, TLS, authentication or WebSocket layer. Scripts and styles belong in separate files. Only supported assets in `public/` are served. Keep secrets and databases outside that directory. Project limits are 64 MiB and 2,048 files, with 1 MiB per API file. Keep `/webrealm.js` and `/api/` reserved.

SQLite access is disabled until you grant it for a trusted app, for example `WebRealm dev my-game --db scores.db`. The database is relative to the working directory and is excluded from builds. The server supports self-contained AICode modules in `api/`. This release does not resolve package manifests in that directory.

## Verify a checkout

```sh
cargo fmt --all -- --check
cargo test --locked --release
cargo clippy --release --all-targets --locked -- -D warnings
cargo build --release --locked
node tests/browser.cjs
```

The browser check uses Node 22+ and Chrome with a fresh test profile under `target/`. Set `WEBREALM_CHROME` to the Chrome executable when it is outside the standard Windows install path. The browser test writes screenshots under `target/`.
