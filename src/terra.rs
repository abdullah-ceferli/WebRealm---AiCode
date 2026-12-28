//! Offline conversion of Overpass "out geom" features into a 1 km city tile.
use crate::Result;
use axum::body::Bytes;
use serde_json::{Value, json};
use std::{collections::BTreeSet, path::Path};

const SOURCE: &[u8] = include_bytes!("../data/baku.osm.json");
pub const STARTER: &[u8] = include_bytes!("../engine/baku.ai");
pub const NOTICE: &[u8] = include_bytes!("../data/README.md");
pub const BAKU: (f64, f64) = (40.3702, 49.8367);
const HALF: f64 = 500.;
type P = [f64; 2];
type Ring = Vec<P>;

struct Grid {
    lat: f64,
    lon: f64,
    x: f64,
    z: f64,
}
impl Grid {
    fn new((lat, lon): (f64, f64)) -> Result<Self> {
        if !(-85.0..=85.0).contains(&lat) || !(-179.9..=179.9).contains(&lon) {
            return Err("Expected a local latitude,longitude centre".into());
        }
        // Radii of curvature of the WGS84 ellipsoid at the tile centre.
        let a = lat.to_radians();
        let e = 0.00669437999014;
        let k = 1. - e * a.sin().powi(2);
        let m = 6378137. * std::f64::consts::PI / 180.;
        Ok(Self {
            lat,
            lon,
            x: m * a.cos() / k.sqrt(),
            z: m * (1. - e) / k.powf(1.5),
        })
    }
    fn project(&self, g: &Value) -> Result<Ring> {
        let coords = g
            .as_array()
            .ok_or("Missing geometry. Use Overpass out geom.")?;
        if coords.len() > 50000 {
            return Err("Geometry too long".into());
        }
        coords
            .iter()
            .map(|p| {
                let lat = p["lat"].as_f64().ok_or("Invalid latitude")?;
                let lon = p["lon"].as_f64().ok_or("Invalid longitude")?;
                if lat.abs() > 90. || lon.abs() > 180. {
                    return Err("Invalid coordinates".into());
                }
                Ok([(lon - self.lon) * self.x, (lat - self.lat) * self.z])
            })
            .collect()
    }
}

fn lerp(a: P, b: P, t: f64) -> P {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}
fn quantize(p: P) -> P {
    p.map(|x| (10. * x.clamp(-HALF, HALF)).round() / 10.)
}

fn polygon(mut p: Ring) -> Option<Ring> {
    if p.len() < 4 || p.first() != p.last() {
        return None;
    }
    p.pop();
    for k in [0, 1] {
        for sign in [-1., 1.] {
            let mut a = *p.last()?;
            let mut next = vec![];
            for b in p {
                let ia = a[k] * sign <= HALF;
                let ib = b[k] * sign <= HALF;
                if ia != ib {
                    next.push(lerp(a, b, (sign * HALF - a[k]) / (b[k] - a[k])))
                }
                if ib {
                    next.push(b)
                }
                a = b;
            }
            p = next;
        }
    }
    for v in &mut p {
        *v = quantize(*v)
    }
    p.dedup();
    if p.first() == p.last() {
        p.pop();
    }
    let area = p
        .iter()
        .zip(p.iter().cycle().skip(1))
        .map(|(a, b)| a[0] * b[1] - a[1] * b[0])
        .sum::<f64>()
        .abs();
    (area >= 0.5 && p.len() >= 3).then_some(p)
}

fn lines(p: Ring) -> Vec<Ring> {
    let mut out: Vec<Ring> = vec![];
    for pair in p.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let (mut lo, mut hi) = (0.0_f64, 1.0_f64);
        for i in [0, 1] {
            let d = b[i] - a[i];
            if d == 0. {
                if a[i].abs() > HALF {
                    hi = -1.
                }
            } else {
                let (u, v) = ((-HALF - a[i]) / d, (HALF - a[i]) / d);
                lo = lo.max(u.min(v));
                hi = hi.min(u.max(v));
            }
        }
        if lo >= hi {
            continue;
        }
        let (a, b) = (quantize(lerp(a, b, lo)), quantize(lerp(a, b, hi)));
        if a == b {
            continue;
        }
        if let Some(last) = out.last_mut()
            && last.last() == Some(&a)
        {
            last.push(b)
        } else {
            out.push(vec![a, b])
        }
    }
    out
}

// OSM coastlines run with water on the right. Close a crossing along
// the square's clockwise perimeter, never straight across the shoreline.
fn shore(mut points: Ring) -> Option<Ring> {
    let edge = |[x, z]: P| {
        if x == -HALF {
            Some(z + HALF)
        } else if z == HALF {
            Some(1500. + x)
        } else if x == HALF {
            Some(2500. - z)
        } else if z == -HALF {
            Some(3500. - x)
        } else {
            None
        }
    };
    let from = edge(*points.last()?)?;
    let mut until = edge(points[0])?;
    if until < from {
        until += 4000.
    }
    let corners = [[-HALF, -HALF], [-HALF, HALF], [HALF, HALF], [HALF, -HALF]];
    for i in 1..=8 {
        let t = i as f64 * 1000.;
        if from < t && t < until {
            points.push(corners[i % 4])
        }
    }
    points.push(points[0]);
    polygon(points)
}

fn number(tags: &Value, key: &str) -> Option<f64> {
    let n = tags[key]
        .as_str()?
        .trim()
        .trim_end_matches('m')
        .trim()
        .parse::<f64>()
        .ok()?;
    (n.is_finite() && n > 0.).then_some(n)
}

// Kinds: building, arterial, local road, path, park, sea, plaza, crossing.
// Building flag low bits: 1 measured tag, 2 mapped levels, 3 estimated.
struct Feature {
    id: u64,
    kind: u8,
    flags: u8,
    count: u8,
    size: f64,
    name: String,
    paths: Vec<Ring>,
}
fn classify(e: &Value, grid: &Grid) -> Result<Option<Feature>> {
    let tags = &e["tags"];
    let tag = |k: &str| tags[k].as_str().unwrap_or("");
    let id = e["id"].as_u64().ok_or("Expected an OSM id")?;
    let mut f = Feature {
        id,
        kind: 0,
        flags: 0,
        count: 0,
        size: 0.,
        name: tag("name").chars().take(100).collect(),
        paths: vec![],
    };
    let road = tag("highway");
    if !matches!(tag("building"), "" | "no") {
        f.kind = 1;
        let levels = number(tags, "building:levels").map(|x| x.round().clamp(1., 120.));
        let h = number(tags, "height");
        let guess = match tag("building") {
            "house" | "garage" | "kiosk" => 1.,
            "apartments" | "hotel" => 5.,
            _ => 2. + (id % 3) as f64,
        };
        let floors = levels
            .or_else(|| h.map(|n| (n / 3.).round()))
            .unwrap_or(guess)
            .clamp(1., 120.);
        f.size = h.unwrap_or(floors * 3.).clamp(1., 500.);
        f.count = floors as u8;
        f.flags = if h.is_some() {
            1
        } else if levels.is_some() {
            2
        } else {
            3
        };
        if tag("building:material") == "glass" || floors >= 8. {
            f.flags |= 4
        }
        if tag("building") == "historic" || tag("name") == "Qız Qalası" {
            f.flags |= 8
        }
    } else if tag("leisure") == "park" || tag("landuse") == "forest" {
        f.kind = 5;
    } else if tag("natural") == "coastline" {
        f.kind = 6;
        f.paths = lines(grid.project(&e["geometry"])?)
            .into_iter()
            .filter_map(shore)
            .collect();
    } else if !road.is_empty() && road != "raceway" && tag("tunnel") != "yes" {
        let major = matches!(
            road,
            "trunk" | "primary" | "secondary" | "motorway" | "trunk_link" | "tertiary"
        );
        let path = matches!(
            road,
            "footway" | "path" | "pedestrian" | "steps" | "cycleway" | "bridleway"
        );
        f.kind = if tag("area") == "yes" {
            7
        } else if tag("footway") == "crossing" {
            8
        } else if path {
            4
        } else if major {
            2
        } else {
            3
        };
        let lanes = number(tags, "lanes")
            .unwrap_or(if major || road == "residential" {
                2.
            } else {
                1.
            })
            .clamp(1., 10.);
        f.count = lanes as u8;
        f.size = number(tags, "width")
            .unwrap_or(match road {
                "pedestrian" => 7.,
                "service" => 4.,
                "steps" => 2.,
                "cycleway" => 2.5,
                _ if path => 1.8,
                _ => lanes * 3.25 + 0.6,
            })
            .clamp(0.5, 45.);
        if number(tags, "width").is_some() {
            f.flags |= 1
        }
        if !tag("lanes").is_empty() {
            f.flags |= 2
        }
        // Direction flags are optional. Older WRC1 extracts are bidirectional.
        if matches!(f.kind, 2 | 3) {
            f.flags |= match tag("oneway") {
                "yes" | "1" | "true" => 8,
                "-1" | "reverse" => 16,
                _ => 0,
            };
        }
        if road == "pedestrian" {
            f.flags |= 4
        }
        if f.kind != 7 {
            f.paths = lines(grid.project(&e["geometry"])?)
        }
    } else {
        return Ok(None);
    }
    if matches!(f.kind, 1 | 5 | 7) {
        if e["type"] == "relation" {
            let members = e["members"]
                .as_array()
                .ok_or("Missing multipolygon members")?;
            for role in ["outer", "inner"] {
                for m in members
                    .iter()
                    .filter(|m| m["role"] == role && m["type"] == "way")
                {
                    let ring = grid.project(&m["geometry"])?;
                    if ring.first() != ring.last() {
                        return Err(format!(
                            "Relation {id} requires stitched members; supply closed rings"
                        )
                        .into());
                    }
                    if let Some(p) = polygon(ring) {
                        f.paths.push(p)
                    }
                }
                if f.paths.is_empty() {
                    break;
                }
            }
        } else if let Some(p) = polygon(grid.project(&e["geometry"])?) {
            f.paths.push(p)
        }
    }
    if f.paths.is_empty() {
        return Ok(None);
    }
    if e["type"] == "relation" {
        f.flags |= 128
    }
    Ok(Some(f))
}

fn convert(data: &[u8], center: (f64, f64)) -> Result<Bytes> {
    let grid = Grid::new(center)?;
    let doc: Value = serde_json::from_slice(data)?;
    let features = doc["elements"]
        .as_array()
        .ok_or("Expected Overpass elements")?;
    let mut seen = BTreeSet::new();
    let mut bytes = b"WRC1".to_vec();
    for x in [
        1000,
        (center.0 * 1e7).round() as i32,
        (center.1 * 1e7).round() as i32,
        0,
    ] {
        bytes.extend(x.to_le_bytes())
    }
    for e in features {
        if !matches!(e["type"].as_str(), Some("way" | "relation")) {
            continue;
        }
        let Some(f) = classify(e, &grid)? else {
            continue;
        };
        if !seen.insert((f.flags & 128, f.id)) {
            continue;
        }
        bytes.extend([f.kind, f.flags, f.count, f.paths.len().try_into()?]);
        bytes.extend(((f.size * 10.).round() as u16).to_le_bytes());
        bytes.extend((f.name.len() as u16).to_le_bytes());
        bytes.extend(f.id.to_le_bytes());
        bytes.extend(f.name.as_bytes());
        for ring in f.paths {
            let n: u16 = ring.len().try_into()?;
            bytes.extend(n.to_le_bytes());
            for p in ring {
                for v in p {
                    bytes.extend(((v * 10.).round() as i16).to_le_bytes())
                }
            }
        }
    }
    bytes[16..20].copy_from_slice(&(seen.len() as u32).to_le_bytes());
    inspect(&bytes)?;
    Ok(bytes.into())
}
pub fn baku() -> Result<Bytes> {
    convert(SOURCE, BAKU)
}

pub fn inspect(mut b: &[u8]) -> Result<Value> {
    fn take<'a>(b: &mut &'a [u8], n: usize) -> Result<&'a [u8]> {
        let (part, rest) = b.split_at_checked(n).ok_or("Truncated WRC1 city")?;
        *b = rest;
        Ok(part)
    }
    let h = take(&mut b, 20)?;
    let word = |p| i32::from_le_bytes(h[p..p + 4].try_into().unwrap());
    let count = word(16);
    if &h[..4] != b"WRC1"
        || word(4) != 1000
        || !(1..=20000).contains(&count)
        || word(8).unsigned_abs() > 850000000
        || word(12).unsigned_abs() > 1800000000
    {
        return Err("Invalid city header or empty district".into());
    }
    let mut kinds = [0; 9];
    let mut provenance = [0; 4];
    let mut vertices = 0;
    for _ in 0..count {
        let x = take(&mut b, 16)?;
        let (kind, flags, levels, rings) = (x[0], x[1], x[2], x[3]);
        let size = u16::from_le_bytes([x[4], x[5]]);
        let name = u16::from_le_bytes([x[6], x[7]]) as usize;
        if !(1..=8).contains(&kind)
            || rings == 0
            || name > 400
            || size > 5000
            || (kind == 1 && (levels == 0 || levels > 120 || size < 10 || flags & 3 == 0))
            || (matches!(kind, 2 | 3 | 4 | 8) && (size == 0 || size > 450 || levels > 10))
        {
            return Err("Invalid WRC1 feature".into());
        }
        std::str::from_utf8(take(&mut b, name)?)?;
        kinds[kind as usize] += 1;
        if kind == 1 {
            provenance[(flags & 3) as usize] += 1
        }
        for _ in 0..rings {
            let n = u16::from_le_bytes(take(&mut b, 2)?.try_into()?) as usize;
            vertices += n;
            if n < 2 || (n < 3 && matches!(kind, 1 | 5 | 6 | 7)) || n > 4096 || vertices > 150000 {
                return Err("Invalid WRC1 geometry size".into());
            }
            for v in take(&mut b, n * 4)?.as_chunks::<2>().0 {
                if i16::from_le_bytes(*v).unsigned_abs() > 5000 {
                    return Err("Invalid city coordinates".into());
                }
            }
        }
    }
    if !b.is_empty() {
        return Err("Trailing WRC1 bytes".into());
    }
    Ok(
        json!({"center":[word(8) as f64/1e7,word(12) as f64/1e7],"areaM2":1000000,
      "buildings":kinds[1],"heightTags":provenance[1],"floorTags":provenance[2],"estimated":provenance[3],
      "roads":kinds[2]+kinds[3],"paths":kinds[4]+kinds[7]+kinds[8],"green":kinds[5],"sea":kinds[6],"vertices":vertices}),
    )
}

pub fn run(args: Vec<String>) -> Result<()> {
    let mut iter = args.iter().map(String::as_str);
    let usage = "WebRealm terra generate baku [--size 1km] [--out DIR] or WebRealm terra import MAP.json --center LAT,LON --out DIR";
    let source = match (iter.next(), iter.next()) {
        (Some("generate"), Some("baku")) => None,
        (Some("import"), Some(path)) => Some(path),
        _ => return Err(usage.into()),
    };
    let (mut out, mut center) = (None, None);
    while let Some(key) = iter.next() {
        let value = iter.next().ok_or(usage)?;
        match key {
            "--out" if out.is_none() && !value.is_empty() => out = Some(value),
            "--size" if value == "1km" => (),
            "--center" if source.is_some() && center.is_none() => {
                let (x, y) = value.split_once(',').ok_or(usage)?;
                center = Some((x.parse()?, y.parse()?));
            }
            _ => return Err(usage.into()),
        }
    }
    let site = if let Some(path) = source {
        let data = crate::world::read_file(Path::new(path), 16 * 1024 * 1024)?;
        let bytes = convert(&data, center.ok_or(usage)?)?;
        let code=Bytes::from_static(b"import webrealm\nworld create \"District\"\nworld load \"city.wr\"\nplayer spawn 0 6 0\nplayer speed 8\ncontrols keyboard mobile\ngame start\n");
        crate::site::Site::from_city(code, bytes)?
    } else {
        crate::site::starter("baku")?
    };
    let dest = Path::new(if source.is_some() {
        out.ok_or(usage)?
    } else {
        out.unwrap_or("baku")
    });
    site.write(dest, false)?;
    println!(
        "{}\nCreated {}. Run WebRealm dev \"{}\".",
        site.world.as_ref().unwrap().config["city"],
        dest.display(),
        dest.display()
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clip_lines_and_polygons_in_local_metres() {
        assert_eq!(
            lines(vec![[-560., 2.], [510., 2.]]),
            vec![vec![[-500., 2.], [500., 2.]]]
        );
        assert!(lines(vec![[-560., 502.], [510., 502.]]).is_empty());
        let corners = polygon(vec![
            [-610., -610.],
            [610., -610.],
            [610., 610.],
            [-610., 610.],
            [-610., -610.],
        ])
        .unwrap();
        assert_eq!(corners.len(), 4);
        assert!(corners.iter().flatten().all(|&v| v.abs() == 500.));
        assert!(polygon(vec![[0., 0.], [0., 0.], [1., 1.], [0., 0.]]).is_none());
    }

    #[test]
    fn motor_road_directions_survive_import() {
        let grid = Grid::new((0., 0.)).unwrap();
        for (direction, expected) in [("yes", 8), ("-1", 16), ("no", 0)] {
            let item = json!({"id":55,"type":"way","tags":{"highway":"residential","oneway":direction},
                "geometry":[{"lat":0,"lon":0},{"lat":0.001,"lon":0.001}]});
            assert_eq!(
                classify(&item, &grid).unwrap().unwrap().flags & 24,
                expected
            );
        }
    }

    #[test]
    fn closed_courtyards_and_measured_heights() {
        let ring = |s: f64| json!([{"lat":-s,"lon":-s},{"lat":-s,"lon":s},{"lat":s,"lon":s},{"lat":s,"lon":-s},{"lat":-s,"lon":-s}]);
        let item = json!({"id":700,"type":"relation","tags":{"building":"yes","height":"17 m"},
            "members":[{"type":"way","role":"outer","geometry":ring(0.001)},{"type":"way","role":"inner","geometry":ring(0.0001)}]});
        let f = classify(&item, &Grid::new((0., 0.)).unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(f.paths.len(), 2);
        assert_eq!(f.size, 17.);
        assert_eq!(f.flags & 3, 1);
    }

    #[test]
    fn baku_is_repeatable_and_detects_damaged_files() {
        let city = baku().unwrap();
        assert_eq!(city, baku().unwrap());
        let info = inspect(&city).unwrap();
        for (key, n) in [
            ("buildings", 598),
            ("heightTags", 5),
            ("floorTags", 252),
            ("estimated", 341),
            ("roads", 198),
            ("paths", 429),
            ("green", 16),
            ("sea", 1),
        ] {
            assert_eq!(info[key], n, "{key}");
        }
        for n in [0, 1, 19, 20, 37, city.len() - 1] {
            assert!(inspect(&city[..n]).is_err());
        }
        let mut damaged = city.to_vec();
        damaged.push(0);
        assert!(inspect(&damaged).is_err());
        damaged.pop();
        damaged[20] = 0;
        assert!(inspect(&damaged).is_err());
        assert!(convert(b"{}", BAKU).is_err());
    }
}
