//! WebRealm's world prelude is expanded before the AICode VM runs.
//! Only the validated result and requested height samples reach the browser.
use crate::Result;
use aicode::Program;
use axum::body::Bytes;
use serde_json::{Value, json};
use std::{fs, io::Read, path::Path};

pub const STARTER: &[u8] = include_bytes!("../examples/ridge/main.ai");
const STEP: i32 = 4;
const WIDTH: i32 = 64;
const HEADER: usize = 16;
const MAX_SIZE: i32 = 8192;

pub fn read_file(path: &Path, limit: usize) -> Result<Bytes> {
    if !fs::symlink_metadata(path).is_ok_and(|m| m.is_file()) {
        return Err(format!("Expected a regular file at {}", path.display()).into());
    }
    let mut data = vec![];
    fs::File::open(path)?
        .take(limit as u64 + 1)
        .read_to_end(&mut data)?;
    if data.len() > limit {
        return Err(format!("File too large: {}", path.display()).into());
    }
    Ok(data.into())
}

fn expand(source: &str) -> Result<(String, Vec<usize>)> {
    let mut original = Vec::new();
    let mut lines = Vec::new();
    let mut started = false;
    for (i, raw) in source.trim_start_matches('\u{feff}').lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let error = |reason: &str| format!("main.ai:{}: {reason}", i + 1);
        if lines.is_empty() {
            if line != "import webrealm" {
                return Err(error("Expected import webrealm").into());
            }
            original.extend([i + 1; 3]);
            lines.push("new wrscene object\nnew wrpoints array\nnew wrviews array".to_owned());
            continue;
        }
        if started {
            return Err(error("game start must be last").into());
        }
        let words = line.split_whitespace().collect::<Vec<_>>();
        let tail = |n| {
            let mut rest = line;
            for _ in 0..n {
                rest = rest
                    .trim_start()
                    .split_once(char::is_whitespace)
                    .map_or("", |(_, b)| b);
            }
            rest.trim_start()
        };
        let put = |key: &str| format!("put wrscene \"{key}\" {}", tail(2));
        let stmt = match words.as_slice() {
            ["world", "create", _, ..] => put("name"),
            ["world", "load", _, ..] => put("map"),
            [
                "terrain",
                key @ ("seed" | "size" | "radius" | "relief"),
                _,
                ..,
            ] => put(key),
            ["player", "speed", _, ..] => put("speed"),
            ["sun", "intensity", _, ..] => put("sun"),
            ["player", "spawn", x, y, z] => {
                format!("put wrscene \"x\" {x}\nput wrscene \"y\" {y}\nput wrscene \"z\" {z}")
            }
            ["camera", "follow", "player"] => "put wrscene \"camera\" \"follow\"".into(),
            ["camera", "overhead"] => "put wrscene \"camera\" \"overhead\"".into(),
            ["controls", "keyboard", "mobile"] | ["controls", "mobile", "keyboard"] => {
                "put wrscene \"controls\" \"both\"".into()
            }
            ["controls", mode @ ("keyboard" | "mobile")] => {
                format!("put wrscene \"controls\" \"{mode}\"")
            }
            ["multiplayer", limit] => format!(r#"put wrscene "multiplayer" {limit}"#),
            ["walker", paint, run] => format!(
                "new wrwalker{i} object\nput wrwalker{i} \"paint\" {paint}\nput wrwalker{i} \"run\" {run}\nput wrscene \"walker\" wrwalker{i}"
            ),
            ["traffic", cars, walkers, seed] => format!(
                "new wrtraffic{i} object\nput wrtraffic{i} \"cars\" {cars}\nput wrtraffic{i} \"walkers\" {walkers}\nput wrtraffic{i} \"seed\" {seed}\nput wrscene \"traffic\" wrtraffic{i}"
            ),
            ["vehicle", paint, limit, acceleration, braking, start] => format!(
                "new wrcar{i} object\nput wrcar{i} \"paint\" {paint}\nput wrcar{i} \"limit\" {limit}\nput wrcar{i} \"acceleration\" {acceleration}\nput wrcar{i} \"braking\" {braking}\nput wrcar{i} \"start\" {start}\nput wrscene \"vehicle\" wrcar{i}"
            ),
            ["view", x, z, yaw, pitch, aerial, _, ..] => format!(
                "new wrview{i} object\nput wrview{i} \"x\" {x}\nput wrview{i} \"z\" {z}\nput wrview{i} \"yaw\" {yaw}\nput wrview{i} \"pitch\" {pitch}\nput wrview{i} \"aerial\" {aerial}\nput wrview{i} \"name\" {}\npush wrviews wrview{i}\nput wrscene \"views\" wrviews",
                tail(6)
            ),
            ["waypoint", x, z, _, ..] => format!(
                "new wrpoint{i} object\nput wrpoint{i} \"x\" {x}\nput wrpoint{i} \"z\" {z}\nput wrpoint{i} \"name\" {}\npush wrpoints wrpoint{i}",
                tail(3)
            ),
            ["game", "start"] => {
                started = true;
                "put wrscene \"points\" wrpoints\nreturn wrscene".into()
            }
            [
                "world" | "player" | "sun" | "terrain" | "camera" | "controls" | "waypoint"
                | "multiplayer" | "walker" | "traffic" | "vehicle" | "view" | "game" | "import"
                | "return",
                ..,
            ] => return Err(error("Invalid WebRealm command or arguments").into()),
            _ => line.to_owned(),
        };
        original.extend(std::iter::repeat_n(i + 1, stmt.lines().count()));
        lines.push(stmt);
    }
    if !started {
        return Err("main.ai: expected game start".into());
    }
    Ok((lines.join("\n"), original))
}

fn label(value: &Value) -> bool {
    value.as_str().is_some_and(|s| {
        !s.trim().is_empty() && s.chars().count() <= 40 && !s.contains(char::is_control)
    })
}

fn scene(source: &str) -> Result<Value> {
    let (code, original) = expand(source)?;
    let program = Program::compile(&code).map_err(|e| {
        let n = e
            .path
            .strip_prefix("source:")
            .and_then(|x| x.split(':').next())
            .and_then(|n| n.parse::<usize>().ok())
            .and_then(|n| n.checked_sub(1).and_then(|index| original.get(index)));
        match n {
            Some(line) => format!("main.ai:{line}: {} ({})", e.message, e.code),
            None => format!("main.ai: {e}"),
        }
    })?;
    let cfg = program
        .run_json("{}")
        .map_err(|e| format!("main.ai: {e}"))?;
    validate(cfg)
}

fn validate(mut cfg: Value) -> Result<Value> {
    if !label(&cfg["name"]) {
        return Err("main.ai: world create needs a title of 1–40 characters".into());
    }
    for (key, default, min, max, integer) in [
        ("size", 2048., 512., MAX_SIZE as f64, true),
        ("seed", 42., 0., u32::MAX as f64, true),
        ("radius", 3., 1., 4., true),
        ("relief", 1., 0., 3., false),
        ("sun", 0.86, 0., 2., false),
        ("speed", 26., 1., 80., false),
        ("y", 0., 0., 50., false),
    ] {
        if cfg.get(key).is_none() {
            cfg[key] = if integer {
                json!(default as i64)
            } else {
                json!(default)
            };
        }
        if !cfg[key].as_f64().is_some_and(|v| (min..=max).contains(&v))
            || (integer && !cfg[key].is_i64())
        {
            return Err(format!("main.ai: invalid {key}, expected {min} to {max}").into());
        }
    }
    let size = cfg["size"].as_i64().unwrap();
    if size % (2 * WIDTH as i64) != 0 {
        return Err("main.ai: terrain size must be a multiple of 128 metres".into());
    }
    if cfg.get("camera").is_none() {
        cfg["camera"] = json!("follow")
    }
    if cfg.get("controls").is_none() {
        cfg["controls"] = json!("both")
    }
    if !matches!(cfg["camera"].as_str(), Some("follow" | "overhead"))
        || !matches!(
            cfg["controls"].as_str(),
            Some("both" | "keyboard" | "mobile")
        )
    {
        return Err("main.ai: invalid camera or controls".into());
    }
    for key in ["x", "z"] {
        if cfg.get(key).is_none() {
            cfg[key] = json!(0)
        }
    }
    let inside = |point: &Value| {
        ["x", "z"].iter().all(|key| {
            point[*key]
                .as_f64()
                .is_some_and(|v| v.abs() <= size as f64 / 2. - 2.)
        })
    };
    // A map can select a different world size. Its exact extent is
    // checked in resolve, after identifying the file format.
    if !inside(&cfg)
        && !(cfg.get("map").is_some()
            && ["x", "z"]
                .iter()
                .all(|k| cfg[*k].as_f64().is_some_and(|n| n.abs() <= 131070.)))
    {
        return Err("main.ai: player spawn outside terrain".into());
    }
    if cfg.get("points").is_none() {
        cfg["points"] = json!([]);
    }
    if let Some(room) = cfg.get("multiplayer")
        && !room.as_u64().is_some_and(|v| (2..=16).contains(&v))
    {
        return Err("Expected a multiplayer capacity of 2 to 16 players".into());
    }
    if let Some(person) = cfg.get("walker")
        && (!person["paint"].as_str().is_some_and(|p| {
            p.len() == 7 && p.starts_with('#') && p[1..].bytes().all(|b| b.is_ascii_hexdigit())
        }) || !person["run"]
            .as_f64()
            .is_some_and(|v| (cfg["speed"].as_f64().unwrap()..=12.).contains(&v)))
    {
        return Err(
            "Expected walker paint #RRGGBB and run speed from walking speed to 12 m/s".into(),
        );
    }
    if let Some(traffic) = cfg.get("traffic") {
        for (field, max) in [("cars", 48), ("walkers", 96), ("seed", u32::MAX as u64)] {
            if !traffic[field].as_u64().is_some_and(|value| value <= max) {
                return Err(format!(
                    "Expected traffic {field} between 0 and {max} as a whole number"
                )
                .into());
            }
        }
    }
    if let Some(car) = cfg.get("vehicle") {
        let range = |field: &str, lo: f64, hi: f64| {
            car[field].as_f64().is_some_and(|v| (lo..=hi).contains(&v))
        };
        if !car["paint"].as_str().is_some_and(|s| {
            s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
        }) || !range("limit", 10., 200.)
            || !range("acceleration", 1., 15.)
            || !range("braking", 2., 25.)
            || !car["start"].is_boolean()
        {
            return Err("Expected vehicle paint #RRGGBB, 10–200 km/h, acceleration 1–15, braking 2–25 and true/false".into());
        }
    }
    if let Some(views) = cfg.get("views") {
        let angle = |v: &Value, limit: f64| v.as_f64().is_some_and(|a| a.abs() <= limit);
        if !views.as_array().is_some_and(|vs| {
            (1..=64).contains(&vs.len())
                && vs.iter().all(|v| {
                    label(&v["name"])
                        && angle(&v["x"], 131070.)
                        && angle(&v["z"], 131070.)
                        && angle(&v["yaw"], std::f64::consts::TAU)
                        && angle(&v["pitch"], 1.4)
                        && angle(&v["aerial"], std::f64::consts::TAU)
                })
        }) {
            return Err("Expected 1–64 named city views with valid coordinates and angles".into());
        }
    }
    if !cfg["points"].as_array().is_some_and(|points| {
        points.len() <= 64 && points.iter().all(|p| inside(p) && label(&p["name"]))
    }) {
        return Err("main.ai: use up to 64 named waypoints inside the terrain".into());
    }
    if cfg.get("city").is_some() {
        return Err("Reserved scene property".into());
    }
    Ok(cfg)
}

pub fn map_name(s: &str) -> bool {
    s.strip_suffix(".wr").is_some_and(|base| {
        !base.is_empty()
            && base.len() <= 80
            && base
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    })
}

pub struct World {
    atlas: Option<crate::atlas::Atlas>,
    pub config: Value,
    pub map: Option<(String, Bytes)>,
    size: i32,
    seed: u32,
    relief: f64,
}

impl World {
    pub fn compile(source: &[u8], root: Option<&Path>) -> Result<Self> {
        Self::with_map(source, root, None)
    }
    pub fn with_map(source: &[u8], root: Option<&Path>, embedded: Option<Bytes>) -> Result<Self> {
        Self::resolve(scene(std::str::from_utf8(source)?)?, root, embedded)
    }
    pub fn from_project(config: Value, maps: &Path) -> Result<Self> {
        let world = Self::resolve(validate(config)?, Some(maps), None)?;
        if world.config.get("city").is_none() {
            return Err("Expected a WRC1 district or WRA1 atlas in maps/".into());
        }
        Ok(world)
    }
    fn resolve(mut config: Value, root: Option<&Path>, embedded: Option<Bytes>) -> Result<Self> {
        let map = if let Some(name) = config.get("map") {
            let name = name
                .as_str()
                .filter(|n| map_name(n))
                .ok_or("main.ai: world load needs a simple local filename like ridge.wr")?
                .to_owned();
            let data = if let Some(map) = embedded {
                map
            } else {
                let path = root.ok_or("Missing map directory")?.join(&name);
                read_file(&path, 192 * 1024 * 1024)?
            };
            let origins =
                std::iter::once(&config).chain(config["views"].as_array().into_iter().flatten());
            if data.starts_with(b"WRA1") {
                let (atlas, city) = crate::atlas::Atlas::load(&data)?;
                if !origins
                    .chain(city["districts"].as_array().into_iter().flatten())
                    .all(|p| atlas.contains(p["x"].as_f64().unwrap(), p["z"].as_f64().unwrap()))
                {
                    return Err("main.ai: city spawn or viewpoint outside the atlas".into());
                }
                config["city"] = city;
                config["size"] = json!(262144);
                return Ok(Self {
                    atlas: Some(atlas),
                    config,
                    map: Some((name, data)),
                    size: 262144,
                    seed: 0,
                    relief: 0.,
                });
            }
            if data.starts_with(b"WRC1") {
                if !origins.clone().all(|p| {
                    ["x", "z"]
                        .iter()
                        .all(|k| p[*k].as_f64().unwrap().abs() <= 498.)
                }) {
                    return Err("main.ai: spawn or viewpoint outside the district".into());
                }
                config["city"] = crate::terra::inspect(&data)?;
                config["size"] = json!(1000);
                return Ok(Self {
                    config,
                    atlas: None,
                    map: Some((name, data)),
                    size: 1000,
                    seed: 0,
                    relief: 0.,
                });
            }
            if ["x", "z"].iter().any(|k| {
                config[*k].as_f64().unwrap().abs() > config["size"].as_f64().unwrap() / 2. - 2.
            }) {
                return Err("main.ai: player spawn outside terrain".into());
            }
            if data.len() < HEADER || &data[..4] != b"WRH1" {
                return Err("Invalid .wr heightmap header".into());
            }
            let word = |i: usize| u32::from_le_bytes(data[i..i + 4].try_into().unwrap());
            if word(4) != config["size"].as_u64().unwrap() as u32
                || word(12) != STEP as u32
                || data.len() != HEADER + 2 * ((word(4) as i32 / STEP + 1) as usize).pow(2)
            {
                return Err(
                    "Map size, sample spacing or length does not match terrain size".into(),
                );
            }
            config["seed"] = json!(word(8));
            Some((name, data))
        } else {
            None
        };
        if config.get("multiplayer").is_some()
            || config.get("walker").is_some()
            || config.get("vehicle").is_some()
            || config.get("traffic").is_some()
        {
            return Err(
                "Vehicles, traffic, walking characters and multiplayer require a WRC1 or WRA1 city map"
                    .into(),
            );
        }
        Ok(Self {
            atlas: None,
            size: config["size"].as_i64().unwrap() as i32,
            seed: config["seed"].as_u64().unwrap() as u32,
            relief: config["relief"].as_f64().unwrap(),
            config,
            map,
        })
    }

    // Shared grid coordinates make neighbouring edges identical, regardless of fetch order.
    fn height(&self, x: i32, z: i32) -> i16 {
        if let Some((_, data)) = &self.map {
            let p = HEADER
                + 2 * (((z + self.size / 2) / STEP) * (self.size / STEP + 1)
                    + (x + self.size / 2) / STEP) as usize;
            return i16::from_le_bytes([data[p], data[p + 1]]);
        }
        let (u, v) = (x as f64, z as f64);
        let phase = (self.seed as f64 - 42.) * 0.37;
        let hills = (u * 0.023 + v * 0.013 + phase).sin() * 5.2
            + (v * 0.027 - u * 0.009 - phase).cos() * 4.2
            + (u * 0.057 - v * 0.04 + phase).sin() * 1.35
            + (v * 0.095 + u * 0.062).cos() * 0.52;
        let valley = (u * 0.010 + phase).cos() * 6. + (v * 0.011 + phase).sin() * 5.;
        let ridge = ((u * 0.021 + phase).cos() * (v * 0.018).sin()).abs();
        // A winding river cuts through the lowest part of the valley.
        let river = (u + 32. - 46. * (v * 0.023 + phase).sin()).abs();
        let h = (4. + hills + valley + ridge * ridge * 11.).min(-1.6 + (river - 9.) * 0.69);
        (h * self.relief * 16.).round() as i16
    }

    pub fn bake(&self) -> Vec<u8> {
        if let Some((_, data)) = &self.map {
            return data.to_vec();
        }
        let mut data = Vec::with_capacity(HEADER + 2 * ((self.size / STEP + 1) as usize).pow(2));
        data.extend(b"WRH1");
        data.extend(self.size.to_le_bytes());
        data.extend(self.seed.to_le_bytes());
        data.extend(STEP.to_le_bytes());
        let half = self.size / 2;
        for z in (-half..=half).step_by(STEP as usize) {
            for x in (-half..=half).step_by(STEP as usize) {
                data.extend(self.height(x, z).to_le_bytes());
            }
        }
        data
    }

    pub fn asset(&self, path: &str) -> Option<Bytes> {
        if self.config.get("city").is_some() {
            return Some(match path {
                "/index.html" => Bytes::from_static(include_bytes!("../engine/city.html")),
                "/navigation.js" => Bytes::from_static(include_bytes!("../engine/navigation.js")),
                "/traffic.js" => Bytes::from_static(include_bytes!("../engine/traffic.js")),
                "/room.js" => Bytes::from_static(include_bytes!("../engine/room.js")),
                "/foot.js" => Bytes::from_static(include_bytes!("../engine/foot.js")),
                "/atlas.js" => Bytes::from_static(include_bytes!("../engine/atlas.js")),
                "/graph.js" => Bytes::from_static(include_bytes!("../engine/graph.js")),
                "/actors.js" => Bytes::from_static(include_bytes!("../engine/actors.js")),
                "/routes.js" => Bytes::from_static(include_bytes!("../engine/routes.js")),
                "/driving.js" => Bytes::from_static(include_bytes!("../engine/driving.js")),
                "/coupe.js" => Bytes::from_static(include_bytes!("../engine/coupe.js")),
                "/city.js" => Bytes::from_static(include_bytes!("../engine/city.js")),
                "/city.css" => Bytes::from_static(include_bytes!("../engine/city.css")),
                "/buildings.js" => Bytes::from_static(include_bytes!("../engine/buildings.js")),
                "/roadspace.js" => Bytes::from_static(include_bytes!("../engine/roadspace.js")),
                "/streets.js" => Bytes::from_static(include_bytes!("../engine/streets.js")),
                "/scene.json" => Bytes::from(self.config.to_string()),
                "/district.wr" if self.atlas.is_none() => self.map.as_ref()?.1.clone(),
                _ if path.starts_with("/atlas/") => self.atlas.as_ref()?.asset(path)?,
                _ => return None,
            });
        }
        Some(match path {
            "/index.html" => Bytes::from_static(include_bytes!("../engine/world.html")),
            "/world.css" => Bytes::from_static(include_bytes!("../engine/world.css")),
            "/world.js" => Bytes::from_static(include_bytes!("../engine/world.js")),
            "/terrain.js" => Bytes::from_static(include_bytes!("../engine/terrain.js")),
            "/scene.json" => Bytes::from(self.config.to_string()),
            _ => {
                let (x, z) = path
                    .strip_prefix("/tiles/")?
                    .strip_suffix(".wr")?
                    .split_once('/')?;
                let bound = self.size / (WIDTH * 2);
                let coord = |s: &str| {
                    s.parse::<i32>()
                        .ok()
                        .filter(|n| (-bound..bound).contains(n))
                };
                let (x, z) = (coord(x)?, coord(z)?);
                let mut tile =
                    Vec::with_capacity(HEADER + 2 * ((WIDTH / STEP + 1) as usize).pow(2));
                tile.extend(b"WRT1");
                for word in [x, z, WIDTH / STEP] {
                    tile.extend(word.to_le_bytes())
                }
                for j in (0..=WIDTH).step_by(STEP as usize) {
                    for i in (0..=WIDTH).step_by(STEP as usize) {
                        tile.extend(self.height(x * WIDTH + i, z * WIDTH + j).to_le_bytes());
                    }
                }
                Bytes::from(tile)
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arithmetic_and_loop_expand_to_aicode() {
        let cfg = scene(
            r#"import webrealm
world create "North  bay"
set speed 10
player speed mul 3 speed
range i 3
  set d mul 32 i
  waypoint d 0 "Gate"
end
game start"#,
        )
        .unwrap();
        assert_eq!(cfg["name"], "North  bay");
        assert_eq!(cfg["speed"], 30);
        assert_eq!(cfg["points"][2]["x"], 64);
        assert_eq!(cfg["points"][0]["x"], 0);
        assert_eq!(cfg["controls"], "both");
    }

    #[test]
    fn invalid_scenes_fail_with_diagnostics() {
        for bad in [
            "player speed -1",
            "terrain size 513",
            "terrain radius 9",
            "terrain radius 1.5",
            "camera chase",
            "player spawn 1 0 44444",
            "waypoint 2000 0 \"Bad\"",
            "world load \"../data.wr\"",
            "terrain seed 4294967296",
            "sun intensity 10",
        ] {
            let s = format!("import webrealm\nworld create \"test\"\n{bad}\ngame start");
            assert!(World::compile(s.as_bytes(), None).is_err(), "{bad}");
        }
        assert!(scene("import webrealm\nworld create \"world\"").is_err());
        assert!(scene("import webrealm\nworld create \"world\"\ngame start\nset x 1").is_err());
        let error = scene(
            "import webrealm\nworld create \"test\"\n# blank\nplayer speed missing\ngame start",
        )
        .unwrap_err();
        assert!(error.to_string().contains("main.ai:4:"), "{error}");
    }

    #[test]
    fn signed_tile_coordinates_and_matching_shared_edges() {
        let w = World::compile(STARTER, None).unwrap();
        let a = w.asset("/tiles/-1/0.wr").unwrap();
        let b = w.asset("/tiles/0/0.wr").unwrap();
        assert_eq!(&a[..4], b"WRT1");
        assert_eq!(a.len(), 16 + 2 * 17 * 17);
        assert_eq!(b, w.asset("/tiles/0/0.wr").unwrap());
        for i in 0..17 {
            let p = 16 + 2 * i * 17;
            assert_eq!(&a[p + 32..p + 34], &b[p..p + 2]);
        }
        for path in [
            "/tiles/-17/0.wr",
            "/tiles/0/16.wr",
            "/tiles/1/2/3.wr",
            "/tiles/0/-2147483648.wr",
            "/main.ai",
            "/tiles/0/1.png",
        ] {
            assert!(w.asset(path).is_none(), "{path}");
        }
    }
}
