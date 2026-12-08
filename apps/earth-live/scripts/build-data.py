#!/usr/bin/env python3
"""Rebuild Earth Live's bundled map data.

Sources (all public domain):
  - Natural Earth 1:110m countries, lakes, rivers and populated places
  - NASA GIBS BlueMarble_ShadedRelief_Bathymetry (Web Mercator tiles)

The app does not run this script. It exists so the compact assets committed in
src/data can be reproduced and audited. Requirements: Python 3, Pillow, curl.

Outputs:
  src/data/countries.geo.json
  src/data/lakes.geo.json
  src/data/rivers.geo.json
  src/data/cities.json
  src/data/earth.webp
"""

from __future__ import annotations

import io
import json
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "src" / "data"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson"
GIBS = (
    "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/"
    "BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg"
)
USER_AGENT = "OpenMiniApps-EarthLive/1.0 (+https://sobabear.com)"


def fetch(url: str) -> bytes:
    result = subprocess.run(
        ["curl", "-fsSL", "-A", USER_AGENT, url],
        check=True,
        capture_output=True,
    )
    return result.stdout


def load_json(url: str) -> dict:
    return json.loads(fetch(url))


def rounded(value, digits: int = 3):
    if isinstance(value, (int, float)):
        return round(value, digits)
    if isinstance(value, list):
        return [rounded(item, digits) for item in value]
    return value


def write_json(name: str, value) -> None:
    path = DATA / name
    path.write_text(json.dumps(value, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"{path.relative_to(ROOT)}  {path.stat().st_size / 1024:.1f} KiB")


def countries() -> None:
    source = load_json(f"{NE}/ne_110m_admin_0_countries.geojson")
    features = []
    for feature in source["features"]:
        properties = feature["properties"]
        iso = properties.get("ISO_A2_EH") or properties.get("ISO_A2") or ""
        if iso == "-99":
            iso = ""
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "iso": iso,
                    "name": properties.get("NAME_EN") or properties.get("NAME") or "",
                    "continent": properties.get("CONTINENT") or "",
                    "label": [
                        round(properties.get("LABEL_X", 0), 2),
                        round(properties.get("LABEL_Y", 0), 2),
                    ],
                },
                "geometry": {
                    "type": feature["geometry"]["type"],
                    "coordinates": rounded(feature["geometry"]["coordinates"]),
                },
            }
        )
    write_json("countries.geo.json", {"type": "FeatureCollection", "features": features})


def lines(name: str, source_name: str) -> None:
    source = load_json(f"{NE}/{source_name}")
    features = []
    for feature in source["features"]:
        label = feature["properties"].get("name")
        if not label:
            continue
        features.append(
            {
                "type": "Feature",
                "properties": {"name": label},
                "geometry": {
                    "type": feature["geometry"]["type"],
                    "coordinates": rounded(feature["geometry"]["coordinates"]),
                },
            }
        )
    write_json(name, {"type": "FeatureCollection", "features": features})


def lakes_and_rivers() -> None:
    lines("lakes.geo.json", "ne_110m_lakes.geojson")
    lines("rivers.geo.json", "ne_110m_rivers_lake_centerlines.geojson")


def cities() -> None:
    source = load_json(f"{NE}/ne_110m_populated_places_simple.geojson")
    places = []
    for feature in source["features"]:
        properties = feature["properties"]
        if properties.get("pop_max", 0) < 500_000:
            continue
        places.append(
            {
                "name": properties.get("name") or properties.get("nameascii") or "",
                "country": properties.get("iso_a2") or "",
                "lat": round(properties.get("latitude", 0), 3),
                "lon": round(properties.get("longitude", 0), 3),
                "pop": properties.get("pop_max", 0),
            }
        )
    places.sort(key=lambda place: -place["pop"])
    write_json("cities.json", places)


def satellite_texture() -> None:
    max_zoom = 3
    size = 256 * (2**max_zoom)
    image = Image.new("RGB", (size, size))
    with tempfile.TemporaryDirectory() as directory:
        tile_dir = Path(directory)
        for zoom in range(max_zoom + 1):
            count = 2**zoom
            for x in range(count):
                for y in range(count):
                    url = GIBS.format(z=zoom, y=y, x=x)
                    tile_path = tile_dir / f"{zoom}-{x}-{y}.jpg"
                    tile_path.write_bytes(fetch(url))
                    tile = Image.open(tile_path).convert("RGB")
                    scale = size // count
                    image.paste(tile.resize((scale, scale), Image.LANCZOS), (x * scale, y * scale))
    out = DATA / "earth.webp"
    image.save(out, "WEBP", quality=72, method=6)
    print(f"{out.relative_to(ROOT)}  {out.stat().st_size / 1024:.1f} KiB")


def main() -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    countries()
    lakes_and_rivers()
    cities()
    satellite_texture()


if __name__ == "__main__":
    main()
