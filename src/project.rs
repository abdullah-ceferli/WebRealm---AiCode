//! Run a native AICode project against its installed, locked WebRealm library.
//! Never resolve a source path from a manifest during check, dev or build.
use crate::{
    Result,
    site::Files,
    world::{World, read_file},
};
use aicode::{MAX_BYTES, Project};
use axum::body::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs, path::Path};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Package {
    version: String,
    functions: BTreeMap<String, String>,
    libraries: BTreeMap<String, BTreeMap<String, String>>,
}

fn digest(data: &impl Serialize) -> Result<String> {
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(data)?)))
}

fn directory(p: &Path) -> Result<()> {
    let meta = fs::symlink_metadata(p)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err(format!("Unexpected reparse point {}", p.display()).into());
        }
    }
    if !meta.is_dir() {
        return Err(format!("Expected directory {}", p.display()).into());
    }
    Ok(())
}

pub fn load(root: &Path) -> Result<(World, Files)> {
    let src = root.join("src");
    let maps = root.join("maps");
    directory(&src)?;
    directory(&src.join("aicode-packages"))?;
    directory(&maps)?;
    let mut files = Files::new();
    let mut meta = |name: &str| -> Result<Bytes> {
        let bytes = read_file(&src.join(name), MAX_BYTES)?;
        files.insert(format!("src/{name}"), bytes.clone());
        Ok(bytes)
    };
    let manifest: Value = serde_json::from_slice(&meta("aicode.json")?)?;
    let lock: Value = serde_json::from_slice(&meta("aicode.lock")?)?;
    let deps = &manifest["dependencies"];
    let pin = &deps["webrealm"];
    let hash = pin["sha256"]
        .as_str()
        .ok_or("Install the webrealm dependency with aicode add")?;
    if hash.len() != 64
        || !hash.bytes().all(|v| v.is_ascii_hexdigit())
        || !deps.as_object().is_some_and(|d| d.len() == 1)
        || lock["format"] != 1
        || &lock["dependencies"] != deps
        || !lock["libraries"].as_object().is_some_and(|d| d.len() == 1)
    {
        return Err("Expected one locked webrealm dependency in src/".into());
    }
    let package: Package = serde_json::from_slice(&meta(&format!("aicode-packages/{hash}.json"))?)?;
    if !package.libraries.is_empty()
        || pin["version"] != package.version
        || hash != digest(&package)?
        || lock["libraries"]["webrealm"] != digest(&package.functions)?
    {
        return Err("Installed webrealm package differs from its lock".into());
    }
    let mut modules = BTreeMap::new();
    for (name, body) in package.functions {
        modules.insert(format!("webrealm.{name}"), body);
    }
    let mut budget = MAX_BYTES;
    for item in fs::read_dir(&src)? {
        let item = item?;
        let name = item
            .file_name()
            .into_string()
            .map_err(|_| "Non-UTF8 file name")?;
        let Some(stem) = name.strip_suffix(".ai") else {
            continue;
        };
        if stem.contains('.') || modules.len() >= aicode::MAX_MODULES {
            return Err(format!("Invalid or excess AICode module {name}").into());
        }
        let data = read_file(&item.path(), budget)?;
        budget -= data.len();
        modules.insert(stem.to_owned(), std::str::from_utf8(&data)?.to_owned());
        files.insert(format!("src/{name}"), data);
    }
    let cfg = Project::compile(&modules)?
        .function("main")?
        .run_json("{}")?;
    let world = World::from_project(cfg, &maps)?;
    let (name, data) = world
        .map
        .as_ref()
        .ok_or("Expected a map from webrealm.city")?;
    files.insert(format!("maps/{name}"), data.clone());
    let notice = maps.join("MAP-CREDITS.md");
    if notice.try_exists()? {
        files.insert("maps/MAP-CREDITS.md".into(), read_file(&notice, MAX_BYTES)?);
    } else if world.config["city"].get("supplemental").is_some() {
        return Err("Include maps/MAP-CREDITS.md with the supplemental map data".into());
    } else if world.config["city"]["center"] == serde_json::json!([40.3702, 49.8367]) {
        files.insert(
            "maps/MAP-CREDITS.md".into(),
            Bytes::from_static(crate::terra::NOTICE),
        );
    }
    Ok((world, files))
}
