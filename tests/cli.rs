use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::TcpStream,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::atomic::{AtomicUsize, Ordering},
    time::Duration,
};

const CLI: &str = env!("CARGO_BIN_EXE_WebRealm");

struct Folder(PathBuf);
impl Folder {
    fn new() -> Self {
        static ID: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "webrealm-{}-{}",
            std::process::id(),
            ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }
    fn call(&self, args: &[&str], ok: bool) -> String {
        let result = Command::new(CLI)
            .args(args)
            .current_dir(&self.0)
            .output()
            .unwrap();
        assert_eq!(
            result.status.success(),
            ok,
            "{args:?}: {}",
            String::from_utf8_lossy(&result.stderr)
        );
        String::from_utf8(if ok { result.stdout } else { result.stderr }).unwrap()
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        if self.0.parent() == Some(std::env::temp_dir().as_path())
            && self.0.symlink_metadata().is_ok_and(|m| m.is_dir())
        {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }
}

struct Server(Child, u16);
impl Server {
    fn start(cli: &Path, dir: &Path, args: &[&str]) -> Self {
        let mut server = Self(
            Command::new(cli)
                .current_dir(dir)
                .args(args)
                .args(["--port", "0"])
                .stdout(Stdio::piped())
                .spawn()
                .unwrap(),
            0,
        );
        let mut line = String::new();
        BufReader::new(server.0.stdout.take().unwrap())
            .read_line(&mut line)
            .unwrap();
        server.1 = line
            .trim()
            .trim_end_matches('/')
            .rsplit(':')
            .next()
            .unwrap()
            .parse()
            .unwrap();
        server
    }
    fn request(&self, method: &str, url: &str, headers: &str, body: &str, expected: u16) -> String {
        let mut socket = TcpStream::connect(("127.0.0.1", self.1)).unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        write!(socket,"{method} {url} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n{headers}Content-Length: {}\r\n\r\n{body}",self.1,body.len()).unwrap();
        let mut data = String::new();
        socket.read_to_string(&mut data).unwrap();
        assert!(
            data.starts_with(&format!("HTTP/1.1 {expected} ")),
            "{url}: {data}"
        );
        data.split_once("\r\n\r\n").unwrap().1.to_string()
    }
    fn get(&self, path: &str) -> String {
        self.request("GET", path, "", "", 200)
    }
    fn post(&self, path: &str, body: &str, status: u16) -> String {
        self.request(
            "POST",
            path,
            "Content-Type: application/json\r\n",
            body,
            status,
        )
    }
}
impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn both_starters_and_non_destructive_builds() {
    let temp = Folder::new();
    assert!(
        temp.call(&["--version"], true)
            .starts_with("WebRealm 1.0.0 (AICode 2.")
    );
    for kind in ["web", "game"] {
        temp.call(&["new", kind, "--template", kind], true);
        assert!(temp.call(&["check", kind], true).contains("\"ok\":true"));
        temp.call(&["new", kind], false);
    }
    temp.call(&["build", "web", "--out", "standalone"], true);
    temp.call(&["build", "web", "--out", "standalone"], false);
    let root = temp.0.join("standalone");
    let cli = root.join(format!("WebRealm{}", std::env::consts::EXE_SUFFIX));
    let server = Server::start(&cli, &root, &["serve"]);
    assert!(server.get("/").contains("WebRealm"));
    assert!(server.get("/api/hello/Ada").contains("Hello, Ada!"));
}

#[test]
fn invalid_projects_fail_before_serving() {
    let temp = Folder::new();
    temp.call(&["new", "app"], true);
    temp.call(&["new", "missing", "--template", "oops"], false);
    assert!(!temp.0.join("missing").exists());
    fs::write(
        temp.0.join("app/api/routes.json"),
        r#"{"routes":{"GET /oops":"course"}}"#,
    )
    .unwrap();
    assert!(temp.call(&["check", "app"], false).contains("/api/"));
    fs::write(temp.0.join("app/public/private.ai"), "return 1").unwrap();
    assert!(temp.call(&["check", "app"], false).contains("private.ai"));
    temp.call(&["build", "app"], false);
    assert!(!temp.0.join("app/dist").exists());
}

#[test]
fn embedded_demo_scores_and_assets() {
    let temp = Folder::new();
    let server = Server::start(Path::new(CLI), &temp.0, &["demo"]);
    assert!(server.get("/").contains("Sunwake"));
    assert!(server.get("/webrealm.js").contains("class Mesh"));
    let course: serde_json::Value = serde_json::from_str(&server.get("/api/course")).unwrap();
    assert_eq!(course["rows"].as_array().unwrap().len(), 44);
    assert_eq!(course["sun"]["direction"].as_array().unwrap().len(), 3);
    assert!(course["sun"]["ambient"].as_f64().unwrap() > 0.0);
    let body = server.post("/api/finish", r#"{"distance":1800,"gems":10}"#, 200);
    assert_eq!(body, r#"{"complete":true,"score":2800}"#);
    for invalid in [
        r#"{"distance":1,"gems":1}"#,
        r#"{"distance":1801,"gems":0}"#,
        "{}",
    ] {
        server.post("/api/finish", invalid, 422);
    }
    server.post("/api/finish", r#"{"gems":1,"gems":2}"#, 400);
    server.request("POST", "/api/finish", "", "{}", 415);
    server.request("GET", "/api/finish", "", "", 405);
    server.request(
        "GET",
        "/api/course",
        "Origin: https://example.org\r\n",
        "",
        403,
    );
    server.request("GET", "/api/course.ai", "", "", 404);
    server.request("GET", "/%2e%2e/api/course.ai", "", "", 400);
    assert_eq!(server.request("HEAD", "/", "", "", 200), "");
}

#[test]
fn refresh_publishes_only_a_checked_snapshot() {
    let temp = Folder::new();
    temp.call(&["new", "app", "--template", "web"], true);
    let server = Server::start(Path::new(CLI), &temp.0, &["dev", "app"]);
    let path = temp.0.join("app/api/greet.ai");
    fs::write(&path, "bad code").unwrap();
    server.request("GET", "/", "", "", 422);
    assert!(server.get("/api/hello/Lee").contains("Hello, Lee!"));
    fs::write(&path, "return 99").unwrap();
    server.get("/");
    assert_eq!(server.get("/api/hello/Lee"), "99");
}

#[test]
fn database_grants_are_explicit() {
    let temp = Folder::new();
    temp.call(&["new", "app", "--template", "web"], true);
    fs::write(
        temp.0.join("app/api/greet.ai"),
        r#"return query "SELECT 7 AS n" []"#,
    )
    .unwrap();
    let denied = Server::start(Path::new(CLI), &temp.0, &["serve", "app"]);
    denied.request("GET", "/api/hello/Ada", "", "", 500);
    let granted = Server::start(
        Path::new(CLI),
        &temp.0,
        &["serve", "app", "--db", ":memory:"],
    );
    assert_eq!(granted.get("/api/hello/Ada"), r#"[{"n":7}]"#);
}

#[test]
fn single_file_world_bake_reload_and_portable_build() {
    let temp = Folder::new();
    temp.call(&["new", "ridge", "--template", "world"], true);
    let root = temp.0.join("ridge");
    assert!(!root.join("api").exists() && !root.join("public").exists());
    let src = fs::read_to_string(root.join("main.ai")).unwrap();
    let server = Server::start(Path::new(CLI), &root, &["dev"]);
    assert!(server.get("/").contains("world.js"));
    assert!(server.get("/scene.json").contains("Pine pass"));
    server.request("GET", "/main.ai", "", "", 404);
    server.request("GET", "/api/world", "", "", 404);
    fs::write(root.join("main.ai"), "import webrealm\ngame start").unwrap();
    server.request("GET", "/", "", "", 422);
    assert!(server.get("/scene.json").contains("Aster Ridge"));
    let custom = src
        .replace("Aster Ridge", "Summit")
        .replace("2048", "1024")
        .replace("player speed 26", "player speed add 10 30");
    fs::write(root.join("main.ai"), &custom).unwrap();
    assert!(server.get("/").contains("world.js"));
    assert!(server.get("/scene.json").contains("\"speed\":40"));
    temp.call(&["bake", "ridge", "--out", "../outside.wr"], false);
    temp.call(&["bake", "ridge", "--out", "ridge.wr"], true);
    temp.call(&["bake", "ridge", "--out", "ridge.wr"], false);
    let data = fs::read(root.join("ridge.wr")).unwrap();
    assert_eq!(&data[0..4], b"WRH1");
    assert_eq!(data.len(), 16 + 257 * 257 * 2);
    let loaded = custom.replace("game start", "world load \"ridge.wr\"\ngame start");
    fs::write(root.join("main.ai"), loaded).unwrap();
    temp.call(&["build", "ridge"], true);
    assert_eq!(fs::read(root.join("dist/ridge.wr")).unwrap(), data);
    let cli = root
        .join("dist")
        .join(format!("WebRealm{}", std::env::consts::EXE_SUFFIX));
    let packed = Server::start(&cli, &root.join("dist"), &["serve"]);
    assert!(packed.get("/scene.json").contains("Summit"));
    packed.request("GET", "/ridge.wr", "", "", 404);
    fs::write(root.join("ridge.wr"), &data[..16]).unwrap();
    assert!(temp.call(&["check", "ridge"], false).contains("length"));
}

#[test]
fn terra_import_and_portable_district() {
    let tmp = Folder::new();
    tmp.call(
        &[
            "terra", "generate", "baku", "--size", "1km", "--out", "district",
        ],
        true,
    );
    tmp.call(&["terra", "generate", "baku", "--out", "district"], false);
    let source = concat!(env!("CARGO_MANIFEST_DIR"), "/data/baku.osm.json");
    tmp.call(
        &[
            "terra",
            "import",
            source,
            "--center",
            "40.3702,49.8367",
            "--out",
            "custom",
        ],
        true,
    );
    tmp.call(
        &[
            "terra", "import", source, "--center", "100,49", "--out", "invalid",
        ],
        false,
    );
    tmp.call(&["terra", "generate", "baku", "--size", "2km"], false);
    let root = tmp.0.join("district");
    let data = fs::read(root.join("baku.wr")).unwrap();
    assert_eq!(data, fs::read(tmp.0.join("custom/city.wr")).unwrap());
    assert!(tmp.call(&["check", "district"], true).contains("Neftçilər"));
    tmp.call(&["build", "district"], true);
    assert_eq!(data, fs::read(root.join("dist/baku.wr")).unwrap());
    assert!(root.join("dist/MAP-CREDITS.md").is_file());
    let server = Server::start(Path::new(CLI), &root.join("dist"), &["serve"]);
    assert!(server.get("/").contains("city.js"));
    assert!(server.get("/driving.js").contains("DistrictPhysics"));
    assert!(server.get("/coupe.js").contains("coupe("));
    assert!(server.get("/scene.json").contains("vehicle"));
    assert!(server.get("/scene.json").contains("\"multiplayer\":8"));
    for file in [
        "/foot.js",
        "/room.js",
        "/routes.js",
        "/navigation.js",
        "/traffic.js",
        "/actors.js",
    ] {
        assert!(!server.get(file).is_empty());
    }
    let room = "/_webrealm/room";
    let update = r#"{"key":"abc123ffabc123ffabc123ffabc123ff","seq":1,"state":{"mode":"walk","x":2,"z":2,"speed":0,"yaw":0,"wave":false}}"#;
    server.request("GET", room, "", "", 405);
    server.request("POST", room, "", update, 415);
    server.request(
        "POST",
        room,
        "Origin: https://other.invalid\r\n",
        update,
        403,
    );
    server.post(room, &" ".repeat(1025), 413);
    server.post(room, "{}", 400);
    assert!(server.post(room, update, 200).contains("\"peers\":[]"));
    server.post(room, update, 409);
    assert!(server.get("/scene.json").contains("\"buildings\":598"));
    server.request("GET", "/main.ai", "", "", 404);
    server.request("GET", "/baku.wr", "", "", 404);
    fs::write(root.join("baku.wr"), &data[..40]).unwrap();
    tmp.call(&["check", "district"], false);
}

#[test]
fn locked_webrealm_project_and_package_integrity() {
    use sha2::{Digest, Sha256};
    let tmp = Folder::new();
    tmp.call(&["new", "starter", "--template", "baku"], true);
    let root = tmp.0.join("game");
    let src = root.join("src");
    fs::create_dir_all(src.join("aicode-packages")).unwrap();
    fs::create_dir(root.join("maps")).unwrap();
    fs::copy(tmp.0.join("starter/baku.wr"), root.join("maps/baku.wr")).unwrap();
    let functions = serde_json::json!({
        "explore":include_str!("../framework/explore.ai").replace("\r\n","\n"),
        "traffic":include_str!("../framework/traffic.ai").replace("\r\n","\n"),
        "walker":include_str!("../framework/walker.ai").replace("\r\n","\n"),
        "multiplayer":include_str!("../framework/multiplayer.ai").replace("\r\n","\n"),
        "vehicle":include_str!("../framework/vehicle.ai").replace("\r\n","\n"),
        "city":include_str!("../framework/city.ai").replace("\r\n","\n"),
        "player":include_str!("../framework/player.ai").replace("\r\n","\n"),
        "view":include_str!("../framework/view.ai").replace("\r\n","\n")
    });
    let snapshot = format!(r#"{{"version":"1.0.0","functions":{functions},"libraries":{{}}}}"#);
    let hash = format!("{:x}", Sha256::digest(snapshot.as_bytes()));
    let body = format!("{:x}", Sha256::digest(functions.to_string()));
    let deps =
        serde_json::json!({"webrealm":{"source":"../offline","version":"1.0.0","sha256":hash}});
    let manifest = serde_json::json!({"version":"0.1.0","dependencies":deps});
    let lock = serde_json::json!({"format":1,"dependencies":deps,"libraries":{"webrealm":body}});
    let cache = src.join(format!("aicode-packages/{hash}.json"));
    fs::write(&cache, &snapshot).unwrap();
    fs::write(src.join("aicode.lock"), lock.to_string()).unwrap();
    fs::write(src.join("aicode.json"), manifest.to_string()).unwrap();
    fs::write(src.join("views.ai"),"new tour array\npush tour call webrealm.view \"Boulevard\" 202.0 -300.0 0.925 0.048 0.925\nreturn tour").unwrap();
    let main = "set pilot call webrealm.player 2.2 8.0 \"both\"\nset scene call webrealm.city \"Bakı\" \"baku.wr\" call views pilot 0.92\nset car call webrealm.vehicle \"#ffa823\" 115.0 6.5 12.0 true\nset person call webrealm.walker \"#aabb33\" 9.0\nset actors call webrealm.traffic 24 40 606\nreturn call webrealm.explore scene car actors person call webrealm.multiplayer 8";
    fs::write(src.join("main.ai"), main).unwrap();
    let config = tmp.call(&["check", "game"], true);
    assert!(config.contains("Boulevard") && config.contains("#ffa823"));
    for bad in [
        main.replace("#ffa823", "#zz0000"),
        main.replace("115.0", "212.0"),
        main.replace("24 40 606", "49 40 606"),
        main.replace("24 40 606", "24 97 606"),
        main.replace("24 40 606", "24 40 -1"),
        main.replace("9.0", "7.0"),
        main.replace("multiplayer 8", "multiplayer 17"),
        main.replace("12.0", "0.0"),
    ] {
        fs::write(src.join("main.ai"), bad).unwrap();
        tmp.call(&["check", "game"], false);
    }
    fs::write(src.join("main.ai"), main).unwrap();
    tmp.call(&["build", "game"], true);
    assert_eq!(config, tmp.call(&["check", "game/dist"], true));
    let server = Server::start(Path::new(CLI), &root, &["dev"]);
    server.request("GET", "/src/main.ai", "", "", 404);
    server.request("GET", "/src/aicode.lock", "", "", 404);
    fs::write(src.join("main.ai"), main.replace("baku.wr", "../baku.wr")).unwrap();
    tmp.call(&["check", "game"], false);
    fs::write(src.join("main.ai"), main).unwrap();
    fs::write(&cache, snapshot.replace("return scene", "return player")).unwrap();
    assert!(tmp.call(&["check", "game"], false).contains("differs"));
    fs::write(&cache, snapshot).unwrap();
    fs::write(
        src.join("aicode.lock"),
        lock.to_string().replace(&hash, "tampered"),
    )
    .unwrap();
    tmp.call(&["check", "game"], false);
}
