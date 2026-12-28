# Central Bakı map data

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). This notice covers the bundled source data and the derived Bakı map database, including the generated `baku.wr`. Keep the notice with shared copies of the data.

`baku.osm.json` is a filtered Overpass geometry export from the earlier Bakı map preview. The snapshot timestamp in the export is 2026-12-27 18:38:36 UTC. Coordinates, way and relation IDs, member geometry and selected tags were retained. Node references, contact information and unrelated tags were dropped.

Terra uses a local WGS84 metre grid centred on 40.3702° N, 49.8367° E. The import clips to a 1,000 m square. Heights and road widths without measurements use estimates. Street furniture, window patterns, storefronts, signs and tree placements are procedural artwork. They do not document actual businesses, individual trees or architectural surveys.

To rebuild the database from this file in a checkout, run `WebRealm terra generate baku --out baku`. The application also embeds this snapshot, so generation works offline. The raw data and the generator are available in the [WebRealm project](https://github.com/abdullah-ceferli/WebRealm---AiCode).
