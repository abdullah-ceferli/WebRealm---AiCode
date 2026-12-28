#![forbid(unsafe_code)]
mod atlas;
mod project;
mod room;
mod server;
mod site;
mod terra;
mod world;
use site::Site;
use std::{
    env,
    io::{self, Write},
    net::{Ipv4Addr, UdpSocket},
    path::PathBuf,
    process::ExitCode,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
const HELP: &str = r#"WebRealm — HTML, 2D and 3D games with AICode
  WebRealm demo [--template game|web|world|baku] [--port PORT]   Run a bundled starter
  WebRealm new DIR [--template game|web|world|baku]         Create an editable project
  WebRealm check [DIR]                           Validate a site or world
  WebRealm bake [DIR] --out NAME.wr              Save terrain inside a world project
  WebRealm dev [DIR] [--port PORT] [--db FILE]   Reload source on page refresh
  WebRealm build [DIR] [--out NEW_DIR]           Write a portable folder (default DIR/dist)
  WebRealm serve [DIR] [--port PORT] [--db FILE] Serve a fixed project snapshot
  WebRealm terra generate baku [--out DIR]      Generate 1 km² of central Bakı
  WebRealm terra import MAP.json --center LAT,LON --out DIR
  WebRealm --version

Default 127.0.0.1:8080. Port 0 picks an available port.
Add --lan or --lan=PRIVATE_IP to demo, dev or serve for phone testing.
Only use a trusted network. Anyone who can reach the address can use the app.
Worlds use main.ai or a locked src/ project with maps/. Sites use public/ and api/. Press Ctrl+C to stop."#;

// A UDP connect selects an interface using the OS route table. No data is sent.
fn private_address(value: Option<&str>) -> Result<Ipv4Addr> {
    let ip = if let Some(text) = value {
        text.parse::<Ipv4Addr>()?
    } else {
        let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
        socket
            .connect((Ipv4Addr::new(192, 0, 2, 1), 9))
            .map_err(|_| "No default route. Use --lan=PRIVATE_IP for a connected network.")?;
        match socket.local_addr()?.ip() {
            std::net::IpAddr::V4(address) => address,
            _ => return Err("No private IPv4 interface found.".into()),
        }
    };
    if !ip.is_private() {
        return Err(
            "Use --lan=PRIVATE_IP with the private IPv4 address of your Wi-Fi adapter.".into(),
        );
    }
    Ok(ip)
}

fn run() -> Result<()> {
    let mut args = env::args().skip(1);
    let cmd = args.next().unwrap_or_default();
    if cmd == "terra" {
        return terra::run(args.collect());
    }
    if args.len() == 0 {
        match cmd.as_str() {
            "" | "--help" | "-h" | "help" => {
                println!("{HELP}");
                return Ok(());
            }
            "--version" | "-V" => {
                println!(
                    "WebRealm {} (AICode {})",
                    env!("CARGO_PKG_VERSION"),
                    aicode::info()["version"].as_str().unwrap()
                );
                return Ok(());
            }
            _ => (),
        }
    }
    let mut dir = None;
    let mut template = None;
    let mut out = None;
    let mut port = None;
    let mut lan = None;
    let mut database = None;
    while let Some(arg) = args.next() {
        let mut value = || {
            args.next()
                .filter(|s| !s.is_empty() && !s.starts_with("--"))
                .ok_or_else(|| format!("Missing value for {arg}"))
        };
        match arg.as_str() {
            "--template" if matches!(cmd.as_str(), "new" | "demo") && template.is_none() => {
                template = Some(value()?)
            }
            "--out" if matches!(cmd.as_str(), "build" | "bake") && out.is_none() => {
                out = Some(PathBuf::from(value()?))
            }
            opt if (opt == "--lan" || opt.starts_with("--lan="))
                && matches!(cmd.as_str(), "demo" | "serve" | "dev")
                && lan.is_none() =>
            {
                lan = Some(private_address(opt.strip_prefix("--lan="))?);
            }
            "--port" if matches!(cmd.as_str(), "demo" | "serve" | "dev") && port.is_none() => {
                port = Some(value()?.parse::<u16>()?)
            }
            "--db" if matches!(cmd.as_str(), "dev" | "serve") && database.is_none() => {
                database = Some(PathBuf::from(value()?))
            }
            _ if !arg.starts_with('-') && !arg.is_empty() && dir.is_none() && cmd != "demo" => {
                dir = Some(PathBuf::from(arg))
            }
            _ => return Err(format!("Unexpected argument {arg}. See WebRealm --help.").into()),
        }
    }
    if cmd == "new" {
        let dest = dir.ok_or("Use WebRealm new DIR")?;
        site::starter(template.as_deref().unwrap_or("game"))?.write(&dest, false)?;
        println!(
            "Created {}. Run WebRealm dev \"{}\"",
            dest.display(),
            dest.display()
        );
        return Ok(());
    }
    if !matches!(
        cmd.as_str(),
        "demo" | "dev" | "serve" | "check" | "build" | "bake"
    ) {
        return Err("See WebRealm --help".into());
    }
    let root = dir.unwrap_or_else(|| PathBuf::from("."));
    let site = if cmd == "demo" {
        site::starter(template.as_deref().unwrap_or("game"))?
    } else {
        Site::load(&root)?
    };
    match cmd.as_str() {
        "check" => {
            if let Some(world) = &site.world {
                println!("{}", serde_json::json!({"ok":true,"world":world.config}));
            } else if let Some(api) = &site.api {
                println!("{}", serde_json::json!({"ok":true,"routes":api.routes()}));
            }
        }
        "bake" => {
            let world = site
                .world
                .as_ref()
                .ok_or("Use bake with a main.ai world project")?;
            let name = out
                .as_deref()
                .and_then(|p| p.to_str())
                .filter(|s| world::map_name(s))
                .ok_or("Use --out NAME.wr with a filename inside this project")?;
            let data = world.bake();
            std::fs::File::create_new(root.join(name))?.write_all(&data)?;
            println!(
                "Saved {name} ({} bytes). Use world load \"{name}\" in main.ai.",
                data.len()
            );
        }
        "build" => {
            let dest = out.unwrap_or_else(|| root.join("dist"));
            site.write(&dest, true)?;
            println!(
                "Built {}. From that folder run .{}WebRealm{} serve",
                dest.display(),
                std::path::MAIN_SEPARATOR,
                std::env::consts::EXE_SUFFIX
            );
        }
        _ => {
            let mut access = aicode::Access::default();
            if let Some(file) = database {
                access.database = Some(aicode::Database::Sqlite(file));
            }
            let live = (cmd == "dev").then_some(root);
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()?
                .block_on(async {
                    let listener = tokio::net::TcpListener::bind((
                        lan.unwrap_or(Ipv4Addr::LOCALHOST),
                        port.unwrap_or(8080),
                    ))
                    .await?;
                    println!(
                        "WebRealm {}   http://{}/",
                        env!("CARGO_PKG_VERSION"),
                        listener.local_addr()?
                    );
                    io::stdout().flush()?;
                    if lan.is_some() {
                        eprintln!("LAN preview active. Open this URL on the same trusted Wi-Fi. Press Ctrl+C to stop sharing.");
                    }
                    server::serve(listener, site, live, access).await
                })?;
        }
    }
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("WebRealm: {e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::private_address;

    #[test]
    fn explicit_lan_is_private_ipv4_only() {
        for address in ["10.0.0.4", "192.168.0.5", "172.16.1.2"] {
            assert_eq!(private_address(Some(address)).unwrap().to_string(), address);
        }
        for address in [
            "",
            "0.0.0.0",
            "127.0.0.1",
            "::",
            "172.32.1.1",
            "8.8.8.8",
            "bad",
        ] {
            assert!(private_address(Some(address)).is_err());
        }
    }
}
