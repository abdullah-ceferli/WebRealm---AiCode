use crate::{
    Result,
    world::{self, World},
};
use aicode::{MAX_BYTES, Project, web::App};
use axum::body::Bytes;
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    path::Path,
};

const ENGINE: &[u8] = include_bytes!("../engine/webrealm.js");
const LIMIT: usize = 64 * 1024 * 1024;
pub(crate) type Files = BTreeMap<String, Bytes>;

pub struct Site {
    pub api: Option<App>,
    pub world: Option<World>,
    files: Files,
}

macro_rules! template {
    ($base:literal, $($file:literal),+ $(,)?) => {
        BTreeMap::from([$(($file.to_string(),Bytes::from_static(include_bytes!(
            concat!("../examples/", $base, "/", $file)
        )))),+])
    };
}

pub fn starter(kind: &str) -> Result<Site> {
    if kind == "baku" {
        return Site::from_city(
            Bytes::from_static(crate::terra::STARTER),
            crate::terra::baku()?,
        );
    }
    if kind == "world" {
        return Site::from_world(Bytes::from_static(world::STARTER), None);
    }
    let files = match kind {
        "game" => template!(
            "sunwake",
            "public/index.html",
            "public/style.css",
            "public/game.js",
            "public/ocean.js",
            "api/routes.json",
            "api/course.ai",
            "api/finish.ai"
        ),
        "web" => template!(
            "hello",
            "public/index.html",
            "public/style.css",
            "public/app.js",
            "api/routes.json",
            "api/greet.ai"
        ),
        _ => return Err("Choose --template game, web, world or baku.".into()),
    };
    Site::compile(files)
}

fn mime(path: &str) -> Option<&'static str> {
    Some(match path.rsplit_once('.')?.1 {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "webp" => "image/webp",
        "jpg" | "jpeg" => "image/jpeg",
        "avif" => "image/avif",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "wasm" => "application/wasm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "glb" => "model/gltf-binary",
        "gltf" => "model/gltf+json",
        "bin" | "wr" => "application/octet-stream",
        "txt" => "text/plain; charset=utf-8",
        _ => return None,
    })
}

// Requests only look up keys in this snapshot. Never open a client-supplied path.
fn collect(root: &Path, dir: &str, files: &mut Files, remaining: &mut usize) -> Result<()> {
    let path = root.join(dir);
    if !fs::symlink_metadata(&path).is_ok_and(|m| m.is_dir()) || dir.matches('/').count() > 16 {
        return Err(format!("Expected a regular directory at {}", path.display()).into());
    }
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| "Use UTF-8 filenames.")?;
        if name.starts_with('.') {
            continue;
        }
        let key = format!("{dir}/{name}");
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            return Err(format!("Links are not allowed inside a site: {key}").into());
        }
        if kind.is_dir() && dir != "api" {
            collect(root, &key, files, remaining)?;
            continue;
        }
        if !kind.is_file()
            || key == "public/webrealm.js"
            || key.starts_with("public/api/")
            || (if dir == "api" {
                name != "routes.json" && !name.ends_with(".ai")
            } else {
                mime(&key).is_none()
            })
        {
            return Err(format!("Unsupported or reserved project entry: {key}").into());
        }
        let mut bytes = Vec::new();
        let cap = if dir == "api" {
            (*remaining).min(MAX_BYTES)
        } else {
            *remaining
        };
        fs::File::open(entry.path())?
            .take(cap as u64 + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() > cap || files.len() >= 2048 {
            return Err(format!("Project size limit exceeded at {key} (64 MiB total, 1 MiB per API file, 2048 files).").into());
        }
        *remaining -= bytes.len();
        files.insert(key, bytes.into());
    }
    Ok(())
}

impl Site {
    fn from_world(source: Bytes, root: Option<&Path>) -> Result<Self> {
        let world = World::compile(&source, root)?;
        Self::world_files(source, world)
    }
    pub fn from_city(source: Bytes, map: Bytes) -> Result<Self> {
        let world = World::with_map(&source, None, Some(map))?;
        Self::world_files(source, world)
    }
    fn world_files(source: Bytes, world: World) -> Result<Self> {
        let mut files = Files::from([("main.ai".to_owned(), source)]);
        if world.config.get("city").is_some() {
            files.insert(
                "MAP-CREDITS.md".into(),
                Bytes::from_static(crate::terra::NOTICE),
            );
        }
        if let Some((name, data)) = &world.map {
            files.insert(name.clone(), data.clone());
        }
        Ok(Self {
            api: None,
            world: Some(world),
            files,
        })
    }
    pub fn load(root: &Path) -> Result<Self> {
        if root.join("src/main.ai").try_exists()?
            && root.join("src/aicode.json").try_exists()?
            && !root.join("public").exists()
        {
            let (world, files) = crate::project::load(root)?;
            return Ok(Self {
                api: None,
                world: Some(world),
                files,
            });
        }
        let entry = root.join("main.ai");
        if fs::symlink_metadata(&entry).is_ok() && !root.join("public").exists() {
            return Self::from_world(world::read_file(&entry, MAX_BYTES)?, Some(root));
        }
        let mut files = Files::new();
        let mut remaining = LIMIT;
        for dir in ["public", "api"] {
            collect(root, dir, &mut files, &mut remaining)?
        }
        Self::compile(files)
    }
    fn compile(files: Files) -> Result<Self> {
        if files.get("public/index.html").is_none_or(|b| b.is_empty()) {
            return Err("Missing public/index.html".into());
        }
        let mut modules = BTreeMap::new();
        for (path, data) in &files {
            if let Some(name) = path
                .strip_prefix("api/")
                .and_then(|n| n.strip_suffix(".ai"))
            {
                if name.contains('.') || name.is_empty() {
                    return Err(format!("Invalid AICode module name: {path}").into());
                }
                modules.insert(name.to_owned(), std::str::from_utf8(data)?.to_owned());
            }
        }
        let config = std::str::from_utf8(
            files
                .get("api/routes.json")
                .ok_or("Missing api/routes.json")?,
        )?;
        let api = App::compile(&Project::compile(&modules)?, config)?;
        for route in api.routes().as_array().ok_or("Invalid route table")? {
            if !route["path"]
                .as_str()
                .is_some_and(|p| p.starts_with("/api/"))
            {
                return Err("WebRealm routes must start with /api/".into());
            }
        }
        Ok(Self {
            files,
            api: Some(api),
            world: None,
        })
    }
    pub fn asset(&self, path: &str) -> Option<(&'static str, Bytes)> {
        let path = if path == "/" { "/index.html" } else { path };
        let file = if path == "/webrealm.js" {
            Bytes::from_static(ENGINE)
        } else if let Some(world) = &self.world {
            world.asset(path)?
        } else {
            self.files.get(&format!("public{path}"))?.clone()
        };
        Some((mime(path)?, file))
    }
    pub fn write(&self, dest: &Path, portable: bool) -> Result<()> {
        if dest.try_exists()? {
            return Err(
                format!("{} already exists. Choose a new directory.", dest.display()).into(),
            );
        }
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::create_dir(dest)?;
        for (name, bytes) in &self.files {
            let path = dest.join(name);
            fs::create_dir_all(path.parent().unwrap())?;
            fs::File::create_new(path)?.write_all(bytes)?;
        }
        if portable {
            let exe = std::env::current_exe()?;
            let out = dest.join(format!("WebRealm{}", std::env::consts::EXE_SUFFIX));
            let mut output = fs::File::create_new(&out)?;
            std::io::copy(&mut fs::File::open(&exe)?, &mut output)?;
            output.set_permissions(fs::metadata(exe)?.permissions())?;
        } else {
            fs::File::create_new(dest.join(".gitignore"))?
                .write_all(b"/dist/\n*.db\n*.db-*\n.env\n")?;
        }
        Ok(())
    }
}
