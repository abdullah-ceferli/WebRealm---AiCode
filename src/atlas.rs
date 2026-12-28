//! WRA1 is a directory of byte ranges inside one immutable, portable archive.
//! Asset requests never resolve user-supplied paths on the filesystem.
use crate::Result;
use axum::body::Bytes;
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Deserialize)]
struct Directory {
    city: Value,
    overview: [usize; 2],
    graph: [usize; 2],
    index: HashMap<String, [usize; 2]>,
}

pub struct Atlas {
    tiles: HashMap<(i32, i32), Bytes>,
    overview: Bytes,
    graph: Bytes,
}

fn word(b: &[u8], i: usize) -> Result<u32> {
    Ok(u32::from_le_bytes(
        b.get(i..i + 4).ok_or("Truncated atlas")?.try_into()?,
    ))
}
fn short(b: &[u8], i: usize) -> Result<usize> {
    Ok(u16::from_le_bytes(b.get(i..i + 2).ok_or("Short feature")?.try_into()?) as usize)
}
fn tile(b: &[u8], x: i32, z: i32) -> Result<()> {
    if !b.starts_with(b"WRT1")
        || word(b, 4)? != 384
        || word(b, 8)? as i32 != x
        || word(b, 12)? as i32 != z
        || b.len() > 4_194_304
    {
        return Err("Bad atlas tile".into());
    }
    let mut i = 20;
    for _ in 0..word(b, 16)? {
        let header = b.get(i..i + 16).ok_or("Truncated feature")?;
        let kind = header[0];
        let count = header[2];
        let rings = header[3];
        let size = short(header, 4)?;
        if !(1..=8).contains(&kind)
            || rings == 0
            || (kind == 1 && (count == 0 || count > 120 || !(10..=5000).contains(&size)))
            || (matches!(kind, 2 | 3 | 4 | 8) && (!(5..=450).contains(&size) || count > 10))
        {
            return Err("Invalid atlas feature".into());
        }
        i += 16 + short(header, 6)?;
        for _ in 0..rings {
            let n = short(b, i)?;
            i += 2;
            if !(2..=10000).contains(&n) {
                return Err("Invalid atlas path".into());
            }
            let path = b.get(i..i + n * 8).ok_or("Truncated coordinates")?;
            if path.as_chunks::<8>().0.iter().any(|p| {
                let a = i32::from_le_bytes(p[0..4].try_into().unwrap());
                let b = i32::from_le_bytes(p[4..8].try_into().unwrap());
                (a as i64 - x as i64 * 3840).abs() > 30000
                    || (b as i64 - z as i64 * 3840).abs() > 30000
            }) {
                return Err("Atlas geometry outside tile neighbourhood".into());
            }
            i += n * 8;
        }
    }
    if i != b.len() {
        return Err("Unexpected atlas data".into());
    }
    Ok(())
}

impl Atlas {
    pub fn load(bytes: &Bytes) -> Result<(Self, Value)> {
        let start = 8 + word(bytes, 4)? as usize;
        if !bytes.starts_with(b"WRA1") || start > 8 * 1024 * 1024 {
            return Err("Invalid atlas header".into());
        }
        let dir: Directory =
            serde_json::from_slice(bytes.get(8..start).ok_or("Truncated directory")?)?;
        let city = dir.city;
        if ![
            "areaM2",
            "buildings",
            "estimated",
            "floorTags",
            "heightTags",
        ]
        .iter()
        .all(|k| city[*k].is_u64())
            || city["step"] != 384
            || city["tiles"].as_u64() != Some(dir.index.len() as u64)
            || dir.index.is_empty()
            || dir.index.len() > 100000
            || !city["frame"].as_array().is_some_and(|frame| {
                frame.len() == 3
                    && frame
                        .iter()
                        .all(|n| n.as_f64().is_some_and(|v| v.abs() <= 300000.))
                    && frame[2].as_f64().unwrap() > 0.
            })
            || !city["districts"].as_array().is_some_and(|d| {
                d.len() <= 64
                    && d.iter().all(|v| {
                        v["name"].is_string()
                            && ["x", "z", "yaw"]
                                .iter()
                                .all(|k| v[k].as_f64().is_some_and(|n| n.abs() < 131072.))
                    })
            })
        {
            return Err("Invalid atlas metadata".into());
        }
        let part = |[offset, size]: [usize; 2]| -> Result<Bytes> {
            let lo = start.checked_add(offset).ok_or("Atlas offset overflow")?;
            let hi = lo
                .checked_add(size)
                .filter(|end| *end <= bytes.len())
                .ok_or("Atlas range overflow")?;
            Ok(bytes.slice(lo..hi))
        };
        let overview = part(dir.overview)?;
        let graph = part(dir.graph)?;
        if !overview.starts_with(b"\x89PNG\r\n\x1a\n") || !graph.starts_with(b"WRG1") {
            return Err("Missing atlas overview or transport graph".into());
        }
        let nodes = word(&graph, 4)? as usize;
        let edges = word(&graph, 8)? as usize;
        if nodes == 0 || nodes > 3000000 || 12 + nodes * 12 + edges * 4 != graph.len() {
            return Err("Invalid route index".into());
        }
        let mut last = 0;
        for i in 0..nodes {
            let offset = word(&graph, 20 + i * 12)? as usize;
            if offset < last || offset > edges {
                return Err("Invalid graph offset".into());
            }
            last = offset;
        }
        for i in 0..edges {
            if (word(&graph, 12 + nodes * 12 + i * 4)? & 0x3fff_ffff) as usize >= nodes {
                return Err("Invalid graph edge".into());
            }
        }
        let mut tiles = HashMap::new();
        let mut total = 0;
        for (key, range) in dir.index {
            let (a, b) = key.split_once(':').ok_or("Invalid cell key")?;
            let (x, z) = (a.parse::<i32>()?, b.parse::<i32>()?);
            let record = part(range)?;
            total += record.len();
            if total > bytes.len() || x.unsigned_abs() > 342 || z.unsigned_abs() > 342 {
                return Err("Atlas limit exceeded".into());
            }
            tile(&record, x, z)?;
            if tiles.insert((x, z), record).is_some() {
                return Err("Duplicate cell".into());
            }
        }
        Ok((
            Self {
                tiles,
                overview,
                graph,
            },
            city,
        ))
    }
    pub fn contains(&self, x: f64, z: f64) -> bool {
        self.tiles
            .contains_key(&((x / 384.).floor() as i32, (z / 384.).floor() as i32))
    }
    pub fn asset(&self, path: &str) -> Option<Bytes> {
        match path {
            "/atlas/overview.png" => Some(self.overview.clone()),
            "/atlas/graph.wr" => Some(self.graph.clone()),
            _ => {
                let (x, z) = path
                    .strip_prefix("/atlas/")?
                    .strip_suffix(".wr")?
                    .split_once('/')?;
                let key = (x.parse::<i32>().ok()?, z.parse::<i32>().ok()?);
                if key.0.unsigned_abs() > 344 || key.1.unsigned_abs() > 344 {
                    return None;
                }
                Some(self.tiles.get(&key).cloned().unwrap_or_default())
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn signed_cell_lookup_and_distant_spawn() {
        // Minimal one-cell directory. No external map or browser needed.
        let dir = serde_json::json!({
            "city":{"tiles":1,"step":384,"areaM2":147456,"buildings":0,
                "estimated":0,"floorTags":0,"heightTags":0,"districts":[],
                "frame":[-1344,192,384]},
            "overview":[0,8],"graph":[8,24],"index":{"-4:0":[32,20]}
        })
        .to_string();
        let mut b = b"WRA1".to_vec();
        b.extend((dir.len() as u32).to_le_bytes());
        b.extend(dir.as_bytes());
        b.extend(b"\x89PNG\r\n\x1a\nWRG1");
        for n in [1_i32, 0, -13440, 1920, 0] {
            b.extend(n.to_le_bytes());
        }
        b.extend(b"WRT1");
        for n in [384_i32, -4, 0, 0] {
            b.extend(n.to_le_bytes());
        }
        let bytes = Bytes::from(b);
        let (atlas, _) = Atlas::load(&bytes).unwrap();
        assert!(atlas.contains(-1536., 0.));
        assert!(atlas.contains(-1152.1, 383.9));
        assert!(!atlas.contains(-1152., 0.));
        assert!(!atlas.contains(-1536., -0.1));
        assert_eq!(atlas.asset("/atlas/-4/0.wr").unwrap().len(), 20);
        assert!(atlas.asset("/atlas/-3/0.wr").unwrap().is_empty());
        assert!(atlas.asset("/atlas/345/0.wr").is_none());
        assert!(Atlas::load(&bytes.slice(..bytes.len() - 1)).is_err());
        let source = "import webrealm\nworld create \"Tiny\"\nworld load \"tiny.wr\"\nplayer spawn -1344 2 192\ngame start";
        let run = |s: &str| crate::world::World::with_map(s.as_bytes(), None, Some(bytes.clone()));
        assert!(run(source).is_ok());
        assert!(run(&source.replace("-1344", "-1152")).is_err());
    }

    #[test]
    fn damaged_ranges_and_tile_headers_are_rejected() {
        for data in [
            b"WRA1".as_slice(),
            b"WRA1\xff\xff\xff\xff",
            b"WRA1\x02\0\0\0{}",
        ] {
            assert!(Atlas::load(&Bytes::copy_from_slice(data)).is_err());
        }
        let mut b = b"WRT1\x80\x01\0\0".to_vec();
        b.extend([0; 12]);
        assert!(tile(&b, 0, 0).is_ok());
        assert!(tile(&b, 1, 0).is_err());
        b[16] = 1;
        assert!(tile(&b, 0, 0).is_err());
    }
}
