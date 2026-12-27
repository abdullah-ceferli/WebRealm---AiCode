#![forbid(unsafe_code)]
mod server;
mod site;
use site::Site;
use std::{
    env,
    io::{self, Write},
    path::PathBuf,
    process::ExitCode,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
const HELP: &str = r#"WebRealm — HTML, 2D and 3D games with AICode
  WebRealm demo [--port PORT]                    Play the included Sunwake game
  WebRealm new DIR [--template game|web]         Create an editable project
  WebRealm check [DIR]                           Validate assets and AICode routes
  WebRealm dev [DIR] [--port PORT] [--db FILE]   Reload source on page refresh
  WebRealm build [DIR] [--out NEW_DIR]           Write a portable folder (default DIR/dist)
  WebRealm serve [DIR] [--port PORT] [--db FILE] Serve a fixed project snapshot
  WebRealm --version

Local address 127.0.0.1, default port 8080. Port 0 picks an available port.
Projects use public/index.html, api/routes.json and api/*.ai. Press Ctrl+C to stop."#;

fn run() -> Result<()> {
    let mut args = env::args().skip(1);
    let cmd = args.next().unwrap_or_default();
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
    let mut database = None;
    while let Some(arg) = args.next() {
        let mut value = || {
            args.next()
                .filter(|s| !s.is_empty() && !s.starts_with("--"))
                .ok_or_else(|| format!("Missing value for {arg}"))
        };
        match arg.as_str() {
            "--template" if cmd == "new" && template.is_none() => template = Some(value()?),
            "--out" if cmd == "build" && out.is_none() => out = Some(PathBuf::from(value()?)),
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
    if !matches!(cmd.as_str(), "demo" | "dev" | "serve" | "check" | "build") {
        return Err("See WebRealm --help".into());
    }
    let root = dir.unwrap_or_else(|| PathBuf::from("."));
    let site = if cmd == "demo" {
        site::starter("game")?
    } else {
        Site::load(&root)?
    };
    match cmd.as_str() {
        "check" => println!(
            "{}",
            serde_json::json!({"ok":true,"routes":site.api.routes()})
        ),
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
                        std::net::Ipv4Addr::LOCALHOST,
                        port.unwrap_or(8080),
                    ))
                    .await?;
                    println!(
                        "WebRealm {}   http://{}/",
                        env!("CARGO_PKG_VERSION"),
                        listener.local_addr()?
                    );
                    io::stdout().flush()?;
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
