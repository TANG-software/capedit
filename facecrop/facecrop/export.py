"""Export the camera move as data your editor can import."""

from __future__ import annotations

import csv
import json
from typing import Any

from .track import Path


def to_json(path: Path, fps: float, extra: dict[str, Any] | None = None) -> dict:
    payload = {
        "format": "facecrop-path",
        "version": 1,
        "fps": round(fps, 6),
        "output": {"width": path.out_w, "height": path.out_h},
        "frames": path.to_records(fps),
        "detected_frames": path.detected,
        "total_frames": path.total,
    }
    if extra:
        payload.update(extra)
    return payload


def write_json(out_path: str, path: Path, fps: float, extra: dict[str, Any] | None = None) -> str:
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(to_json(path, fps, extra), fh, indent=2)
    return out_path


def write_csv(out_path: str, path: Path, fps: float) -> str:
    """Columns: timecode,frame,time,x,y,w,h,roll -- easy to import as keyframes."""
    rows = path.to_records(fps)
    with open(out_path, "w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(["timecode", "frame", "time", "x", "y", "w", "h", "roll_deg"])
        for r in rows:
            secs = r["time"]
            mins = int(secs // 60)
            writer.writerow(
                [
                    f"{mins:02d}:{secs - mins * 60:06.3f}",
                    r["frame"],
                    f"{secs:.6f}",
                    r["x"],
                    r["y"],
                    r["w"],
                    r["h"],
                    f"{r['roll']:.3f}",
                ]
            )
    return out_path


def write_ffmpeg_filter(out_path: str, path: Path, fps: float, max_keys: int = 240) -> str:
    """A crop filter using linear interpolation between sampled keyframes.

    Usable as:  ffmpeg -i in.mp4 -vf "$(cat crop.txt),scale=1080:-2" out.mp4
    """
    rows = path.to_records(fps)
    if not rows:
        raise ValueError("empty path")
    step = max(1, len(rows) // max_keys)
    keys = rows[::step]
    if keys[-1] is not rows[-1]:
        keys.append(rows[-1])

    def interp(field: str) -> str:
        expr = f"{keys[-1][field]}"
        for prev, cur in zip(reversed(keys[:-1]), reversed(keys[1:])):
            t0, t1 = prev["time"], cur["time"]
            if t1 <= t0:
                continue
            frac = f"clip((t-{t0:.4f})/{t1 - t0:.4f},0,1)"
            expr = f"if(lt(t,{t1:.4f}),{prev[field]}+({cur[field]}-{prev[field]})*{frac},{expr})"
        return expr

    x, y = interp("x"), interp("y")
    w, h = keys[0]["w"], keys[0]["h"]
    text = f"crop=w={w}:h={h}:x='{x}':y='{y}'"
    with open(out_path, "w", encoding="utf-8") as fh:
        fh.write(text + "\n")
    return out_path
