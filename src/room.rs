//! One opt-in, memory-only presence room per district server.
//! Only public player numbers and bounded poses are shared with other clients.
use axum::{
    body::{Body, to_bytes},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

const TTL: Duration = Duration::from_secs(8);
const BAD: StatusCode = StatusCode::BAD_REQUEST;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Parking {
    x: f64,
    z: f64,
    yaw: f64,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Walk,
    Drive,
    Away,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Pose {
    mode: Mode,
    x: f64,
    z: f64,
    yaw: f64,
    speed: f64,
    wave: bool,
    parked: Option<Parking>,
}

fn in_district(x: f64, z: f64, yaw: f64, half: f64) -> bool {
    x.abs() <= half && z.abs() <= half && yaw.abs() <= std::f64::consts::PI
}

impl Pose {
    fn valid(&self, half: f64) -> bool {
        in_district(self.x, self.z, self.yaw, half)
            && self.speed.abs() <= if self.mode == Mode::Drive { 56. } else { 12. }
            && self
                .parked
                .is_none_or(|p| self.mode != Mode::Drive && in_district(p.x, p.z, p.yaw, half))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Update {
    key: String,
    seq: u64,
    // A null pose leaves the room immediately.
    state: Option<Pose>,
}

struct Player {
    id: u32,
    seq: u64,
    seen: Instant,
    pose: Pose,
}

#[derive(Default)]
pub struct Room {
    half: Option<f64>,
    next: u32,
    players: HashMap<String, Player>,
}

#[derive(Serialize)]
struct Peer {
    id: u32,
    state: Pose,
}

#[derive(Serialize)]
struct Snapshot {
    id: u32,
    peers: Vec<Peer>,
}

impl Room {
    fn exchange(
        &mut self,
        update: Update,
        limit: usize,
        now: Instant,
    ) -> Result<Snapshot, StatusCode> {
        let Update { key, seq, state } = update;
        if key.len() != 32
            || !key.bytes().all(|b| b.is_ascii_hexdigit())
            || seq == 0
            || state.is_some_and(|s| !s.valid(self.half.unwrap_or(500.)))
        {
            return Err(BAD);
        }
        self.players
            .retain(|_, p| now.saturating_duration_since(p.seen) < TTL);
        if self.players.get(&key).is_some_and(|p| p.seq >= seq) {
            return Err(StatusCode::CONFLICT);
        }
        let Some(pose) = state else {
            self.players.remove(&key);
            return Ok(Snapshot {
                id: 0,
                peers: vec![],
            });
        };
        let id = if let Some(p) = self.players.get(&key) {
            p.id
        } else {
            if self.players.len() >= limit {
                return Err(StatusCode::TOO_MANY_REQUESTS);
            }
            self.next = self.next.wrapping_add(1).max(1);
            self.next
        };
        self.players.insert(
            key,
            Player {
                id,
                seq,
                seen: now,
                pose,
            },
        );
        let peers = self
            .players
            .values()
            .filter(|p| p.id != id)
            .map(|p| Peer {
                id: p.id,
                state: p.pose,
            })
            .collect();
        Ok(Snapshot { id, peers })
    }
}

pub async fn sync(
    room: &Mutex<Room>,
    limit: usize,
    half: f64,
    headers: &HeaderMap,
    body: Body,
) -> Result<Response, StatusCode> {
    let json = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(';').next());
    if !json.is_some_and(|s| s.trim().eq_ignore_ascii_case("application/json")) {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let data = tokio::time::timeout(Duration::from_secs(2), to_bytes(body, 1024))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    let update: Update = serde_json::from_slice(&data).map_err(|_| BAD)?;
    let mut room = room.lock().map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if room.half != Some(half) {
        room.players.clear();
        room.half = Some(half);
    }
    let snapshot = room.exchange(update, limit, Instant::now())?;
    let payload = serde_json::to_vec(&snapshot).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(([(header::CONTENT_TYPE, "application/json")], payload).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pose(key: char, seq: u64) -> Update {
        Update {
            key: key.to_string().repeat(32),
            seq,
            state: Some(Pose {
                mode: Mode::Walk,
                x: 1.,
                z: -2.,
                yaw: 0.,
                speed: 1.,
                wave: false,
                parked: None,
            }),
        }
    }
    #[test]
    fn room_is_bounded_and_expires_silent_peers() {
        let mut room = Room::default();
        let t = Instant::now();
        let a = room.exchange(pose('a', 1), 2, t).unwrap();
        assert!(a.peers.is_empty());
        let b = room.exchange(pose('b', 2), 2, t).unwrap();
        assert_eq!(b.peers[0].id, a.id);
        assert!(!serde_json::to_string(&b).unwrap().contains(&"a".repeat(32)));
        assert_eq!(
            room.exchange(pose('c', 1), 2, t).err(),
            Some(StatusCode::TOO_MANY_REQUESTS)
        );
        assert_eq!(
            room.exchange(pose('b', 1), 2, t).err(),
            Some(StatusCode::CONFLICT)
        );
        assert_eq!(
            room.exchange(pose('b', 3), 2, t + Duration::from_secs(4))
                .unwrap()
                .id,
            b.id
        );
        let c = room.exchange(pose('c', 2), 2, t + TTL).unwrap();
        assert_eq!(c.peers.len(), 1);
        assert_eq!(c.peers[0].id, b.id);
        let mut leave = pose('b', 4);
        leave.state = None;
        room.exchange(leave, 2, t + TTL).unwrap();
        assert!(
            room.exchange(pose('c', 3), 2, t + TTL)
                .unwrap()
                .peers
                .is_empty()
        );
    }
    #[test]
    fn invalid_positions_are_rejected() {
        let mut room = Room::default();
        let mut u = pose('a', 1);
        u.state.as_mut().unwrap().x = 501.;
        assert_eq!(room.exchange(u, 2, Instant::now()).err(), Some(BAD));
        let mut u = pose('a', 2);
        u.state.as_mut().unwrap().parked = Some(Parking {
            x: 1.,
            z: 900.,
            yaw: 0.,
        });
        assert_eq!(room.exchange(u, 2, Instant::now()).err(), Some(BAD));
        assert!(room.players.is_empty());
    }
}
