# Pistes and lifts

The game ships two downloadable network extracts under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep the source credits and share modified databases under the same license.

| Network | Piste segments | Piste polygons | Lift lines | Official resort map |
| --- | ---: | ---: | ---: | --- |
| [Tignes](dist/data/tignes.json) | 188 | 42 | 42 | [Tignes – Val d’Isère](https://www.tignes.net/ski/domaine-skiable/plan-des-pistes) |
| [Les Arcs](dist/data/les-arcs.json) | 476 | 83 | 75 | [Les Arcs – Peisey-Vallandry](https://www.lesarcs.com/fr/guide-pratique-les-arcs/domaines-et-remontees-mecaniques) |

Network data comes from [OpenSkiData](https://www.openskidata.org/) and [OpenSkiMap.org](https://openskimap.org/), © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), [Skimap.org](https://skimap.org/), [Who's On First](https://whosonfirst.org/) and © [Mapterhorn](https://mapterhorn.com/). The game renders elevations from a separate [IGN terrain grid](ELEVATION.md). The official resort maps above are references for comparison.

## What the counts mean

A single named piste may have several segments, branches and an area outline. Counts include connectors, snow parks, unnamed features and small lifts. The extractor selects the Tignes side of Tignes – Val d’Isère and the Les Arcs sector of Paradiski, including Peisey-Vallandry. It skips selected rail passing loops and the Vanoise Express connection to La Plagne.

Village labels are anchored to nearby lift terminals. Zoom in to separate close labels. The extractor preserves `mogul` and `backcountry` grooming tags as `surface` on individual lines and polygons. These tags affect the snow texture and resistance. A piste can have several surfaces along its length.

The source's `operating` flag describes a facility's general status. The game has no live opening, snow or hazard feed. Coverage, grooming and difficulty tags can be incomplete. Use the resort maps for real-world trip planning.

## Rebuild the extracts

This checkout uses OpenSkiData format `16.0.0` from the build completed on 13 December 2026 at 23:51 UTC. Its OpenStreetMap snapshot is from 01:00 UTC that day. For identical output, use that build's original `runs.geojson` and `lifts.geojson`. The [published metadata](https://tiles.openskimap.org/metadata.json) and files change daily.

Run these commands from the project root for a fresh build. [OpenSkiData's download terms](https://www.openskidata.org/#downloads) allow automated downloads at most once per day. Reuse an existing local export when available. Allow about 1 GB of disk space.

```sh
export_dir="$(mktemp -d)"
curl --fail --location --compressed https://tiles.openskimap.org/metadata.json --output "$export_dir/meta.json"
curl --fail --location --compressed https://tiles.openskimap.org/geojson/runs.geojson --output "$export_dir/runs.geojson"
curl --fail --location --compressed https://tiles.openskimap.org/geojson/lifts.geojson --output "$export_dir/lifts.geojson"
python3 tools/trails.py "$export_dir"
```

[The extractor](tools/trails.py) uses the Python standard library. It expects one complete feature per line in the original GeoJSON layout. It uses endpoint elevations to orient pistes downhill and lifts uphill, keeps polygon exteriors, defaults missing difficulties to `easy`, shortens lift names and preserves upstream source IDs. Coordinates are local metres east and south of each file's `origin` longitude and latitude, rounded to two decimals. Check the printed counts against the table and review the network changes before replacing a snapshot.

## Lift details

Seat counts, bubbles and grips come from the OpenStreetMap ways behind each lift line. They were retrieved through the [Overpass API](https://overpass-api.de/) on 14 December 2026, © OpenStreetMap contributors (ODbL).

| Extract | Lifts with details | With seat counts |
| --- | ---: | ---: |
| [Tignes](dist/data/tignes-lift-details.json) | 27 | 25 |
| [Les Arcs](dist/data/les-arcs-lift-details.json) | 44 | 41 |

Each file maps a lift's source way (`way/…`, as in `sources`) to the `aerialway:occupancy`, `bubble`, `detachable`, `heating` and `capacity` tags it carries, as `seats`, `bubble`, `detachable`, `heating` and `capacity`. In the game a chair gets its real number of seats, a bubble when it has one and a smaller station and closer chairs when it is fixed-grip. A tram's cabin grows with its capacity. The station signs use the French codes: TSD for a detachable chair, TSF for a fixed-grip one, TC for a gondola, TPH for a tram and TK for a drag lift. A chair with no tags is drawn as a detachable quad, and a gondola as an eight-seat cabin.

```sh
cache="$(mktemp -d)"
(cd tools && python3 -B lift_details.py "$cache")
```

The script reads the lift sources from the extracts above, makes one Overpass request per resort, caches each response in the supplied directory and retries when Overpass sheds load.
