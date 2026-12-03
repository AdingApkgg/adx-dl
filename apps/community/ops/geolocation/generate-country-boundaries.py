#!/usr/bin/env python3
"""Generate the compact, versioned browser lookup data from Natural Earth."""

import argparse
import hashlib
import json
import sys

from pathlib import Path

UPSTREAM_SHA256 = "b8d421aca6e9e08e8cdf09cc26af111cc3e0deba4fe915611d58ade71e8a4db0"
SCALE = 10_000


def quantized_ring(points):
    ring = []
    for longitude, latitude, *_ in points:
        point = (round(longitude * SCALE), round(latitude * SCALE))
        if not ring or ring[-1] != point:
            ring.append(point)
    if len(ring) > 1 and ring[0] == ring[-1]:
        ring.pop()
    return ring if len(set(ring)) >= 3 else []


def delta_ring(ring):
    coordinates = [value for point in ring for value in point]
    return coordinates[:2] + [
        current - previous for previous, current in zip(coordinates, coordinates[2:])
    ]


def polygon_record(code, points):
    exterior = quantized_ring(points[0])
    if not exterior:
        return None
    xs, ys = zip(*exterior)
    rings = [exterior]
    rings.extend(hole for points in points[1:] if (hole := quantized_ring(points)))
    return (code, min(xs), min(ys), max(xs), max(ys), [delta_ring(ring) for ring in rings])


def generate(source):
    records = []
    for feature in source["features"]:
        # This field falls back to the regional code for subunits, preserves overseas
        # territories, and covers CLDR-compatible exceptional codes such as XK.
        code = feature["properties"]["ISO_A2_EH"]
        if len(code) != 2 or not code.isascii() or not code.isalpha() or not code.isupper():
            continue
        shape = feature["geometry"]
        if shape["type"] == "Polygon":
            polygons = [shape["coordinates"]]
        elif shape["type"] == "MultiPolygon":
            polygons = shape["coordinates"]
        else:
            raise ValueError(f"Unexpected geometry: {shape['type']}")
        for points in polygons:
            if (record := polygon_record(code, points)) is not None:
                records.append(record)
    return (
        f'{{"format":1,"scale":{SCALE},"polygons":[\n'
        + ",\n".join(json.dumps(row, separators=(",", ":")) for row in records)
        + "\n]}\n"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--check", action="store_true", help="compare with the checked-in output")
    args = parser.parse_args()

    data = args.source.read_bytes()
    if hashlib.sha256(data).hexdigest() != UPSTREAM_SHA256:
        sys.exit("Natural Earth source hash does not match v5.1.2")
    result = generate(json.loads(data))
    if args.check:
        if args.output.read_text(encoding="utf-8") != result:
            sys.exit("Generated country boundaries differ from the checked-in data")
    else:
        args.output.write_text(result, encoding="utf-8")


if __name__ == "__main__":
    main()
