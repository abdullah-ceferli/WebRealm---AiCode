use crate::site::Site;
use aicode::{Access, MAX_BYTES, parse_json};
use axum::{
    Router,
    body::{Body, to_bytes},
    extract::{Request, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use percent_encoding::percent_decode_str;
use std::{
    collections::BTreeMap,
    path::PathBuf,
    sync::{Arc, RwLock},
    time::Duration,
};
use tokio::{net::TcpListener, sync::Semaphore};

struct Host {
    site: RwLock<Arc<Site>>,
    source: Option<PathBuf>,
    access: Access,
    address: std::net::SocketAddr,
    slots: Arc<Semaphore>,
    room: std::sync::Mutex<crate::room::Room>,
}

pub async fn serve(
    listener: TcpListener,
    site: Site,
    source: Option<PathBuf>,
    access: Access,
) -> std::io::Result<()> {
    let address = listener.local_addr()?;
    let state = Arc::new(Host {
        site: RwLock::new(Arc::new(site)),
        source,
        access,
        address,
        slots: Arc::new(Semaphore::new(8)),
        room: Default::default(),
    });
    axum::serve(listener, Router::new().fallback(handle).with_state(state)).await
}

fn trusted(headers: &HeaderMap, address: std::net::SocketAddr) -> bool {
    let port = address.port();
    for name in ["host", "origin", "sec-fetch-site", "content-type"] {
        if headers.get_all(name).iter().count() > 1 {
            return false;
        }
    }
    let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    let suffix = if port == 80 {
        String::new()
    } else {
        format!(":{port}")
    };
    (host == format!("{}{suffix}", address.ip())
        || (address.ip().is_loopback() && host == format!("localhost{suffix}")))
        && headers.get(header::ORIGIN).is_none_or(|v| {
            v.to_str()
                .ok()
                .is_some_and(|s| s == format!("http://{host}"))
        })
        && headers
            .get("sec-fetch-site")
            .is_none_or(|v| v == "none" || v == "same-origin")
}

async fn handle(State(host): State<Arc<Host>>, req: Request) -> Response {
    let mut response = match dispatch(host, req).await {
        Ok(r) => r,
        Err(status) => (
            status,
            [(header::CONTENT_TYPE, "application/json")],
            serde_json::json!({"error":status.canonical_reason()}).to_string(),
        )
            .into_response(),
    };
    let h = response.headers_mut();
    h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    h.insert(header::X_CONTENT_TYPE_OPTIONS, "nosniff".parse().unwrap());
    h.insert(header::CONTENT_SECURITY_POLICY,"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; img-src 'self' data: blob:".parse().unwrap());
    response
}

const INTERNAL: StatusCode = StatusCode::INTERNAL_SERVER_ERROR;
const BAD: StatusCode = StatusCode::BAD_REQUEST;
async fn dispatch(host: Arc<Host>, request: Request) -> Result<Response, StatusCode> {
    if !trusted(request.headers(), host.address) {
        return Err(StatusCode::FORBIDDEN);
    }
    let (parts, body) = request.into_parts();
    let method = parts.method.as_str();
    let raw = parts.uri.path();
    if raw == "/_webrealm/room" {
        let (capacity, half) = host
            .site
            .read()
            .map_err(|_| INTERNAL)?
            .world
            .as_ref()
            .and_then(|w| {
                Some((
                    w.config["multiplayer"].as_u64()?,
                    w.config["size"].as_f64()? / 2.,
                ))
            })
            .ok_or(StatusCode::NOT_FOUND)?;
        if method != "POST" {
            return Err(StatusCode::METHOD_NOT_ALLOWED);
        }
        let _permit = host
            .slots
            .try_acquire()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        return crate::room::sync(&host.room, capacity as usize, half, &parts.headers, body).await;
    }
    if raw.starts_with("/api/") {
        let site = host.site.read().map_err(|_| INTERNAL)?.clone();
        if site.api.is_none() {
            return Err(StatusCode::NOT_FOUND);
        }
        let permit = host
            .slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        let bytes = tokio::time::timeout(Duration::from_secs(5), to_bytes(body, MAX_BYTES))
            .await
            .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
            .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
        let payload = if bytes.is_empty() {
            None
        } else {
            let format = parts
                .headers
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .split(';')
                .next()
                .unwrap_or("")
                .trim();
            if !format.eq_ignore_ascii_case("application/json") {
                return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
            }
            Some(parse_json(std::str::from_utf8(&bytes).map_err(|_| BAD)?).map_err(|_| BAD)?)
        };
        let mut headers = BTreeMap::new();
        for (k, v) in parts.headers.iter() {
            if k == header::COOKIE {
                continue;
            }
            if headers
                .insert(k.to_string(), v.to_str().map_err(|_| BAD)?.to_owned())
                .is_some()
            {
                return Err(BAD);
            }
        }
        let answer = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            let target = parts.uri.path_and_query().map_or("/", |v| v.as_str());
            site.api
                .as_ref()
                .expect("API snapshot checked above")
                .dispatch(
                    parts.method.as_str(),
                    target,
                    &headers,
                    payload,
                    &host.access,
                )
        })
        .await
        .map_err(|_| INTERNAL)?
        .map_err(|error| {
            eprintln!("WebRealm API error: {}", error.code);
            INTERNAL
        })?;
        let mut response = Response::builder()
            .status(answer.status)
            .header(header::CONTENT_TYPE, "application/json; charset=utf-8");
        if !answer.allow.is_empty() {
            response = response.header(header::ALLOW, answer.allow.join(", "))
        }
        let body = if matches!(answer.status, 204 | 205 | 304) {
            Body::empty()
        } else {
            Body::from(answer.body.to_string())
        };
        return response.body(body).map_err(|_| INTERNAL);
    }
    if !matches!(method, "GET" | "HEAD") {
        return Err(StatusCode::METHOD_NOT_ALLOWED);
    }
    let path = percent_decode_str(raw).decode_utf8().map_err(|_| BAD)?;
    if path.contains(['\\', '\0']) || path.split('/').any(|p| matches!(p, "." | "..")) {
        return Err(BAD);
    }
    if (path == "/" || path.ends_with(".html"))
        && let Some(root) = host.source.clone()
    {
        let permit = host
            .slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        let next = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            Site::load(&root)
        })
        .await
        .map_err(|_| INTERNAL)?;
        match next {
            Ok(snapshot) => *host.site.write().map_err(|_| INTERNAL)? = Arc::new(snapshot),
            Err(e) => {
                return Ok((
                    StatusCode::UNPROCESSABLE_ENTITY,
                    format!("WebRealm could not reload the project.\n{e}"),
                )
                    .into_response());
            }
        }
    }
    let (mime, bytes) = host
        .site
        .read()
        .map_err(|_| INTERNAL)?
        .asset(&path)
        .ok_or(StatusCode::NOT_FOUND)?;
    Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, bytes.len())
        .body(if method == "HEAD" {
            Body::empty()
        } else {
            Body::from(bytes)
        })
        .map_err(|_| INTERNAL)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn host_and_origin_must_match_bound_interface() {
        let mut headers = HeaderMap::new();
        let lan = "192.168.1.42:8080".parse().unwrap();
        let local = "127.0.0.1:8080".parse().unwrap();
        headers.insert(header::HOST, "localhost:8080".parse().unwrap());
        assert!(trusted(&headers, local));
        assert!(!trusted(&headers, lan));
        headers.insert(header::HOST, "192.168.1.42:8080".parse().unwrap());
        assert!(!trusted(&headers, local));
        assert!(trusted(&headers, lan));
        headers.insert(header::ORIGIN, "http://192.168.1.43:8080".parse().unwrap());
        assert!(!trusted(&headers, lan));
        headers.insert(header::ORIGIN, "http://192.168.1.42:8080".parse().unwrap());
        assert!(trusted(&headers, lan));
    }
}
