"""Measure how well an output video holds the eye line.

    python tools/check.py output.mp4 --anchor 0.3333

Re-detects faces in the rendered video and reports where the eye line actually
lands, plus how much the camera moved per frame (jitter).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import statistics
import sys

import cv2

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from facecrop.detect import MeshRefiner, YuNetDetector  # noqa: E402


def check(video: str, anchor: float, model: str | None = None, max_frames: int = 400,
          measure_roll: bool = False) -> dict:
    det = YuNetDetector(model_path=model, score_threshold=0.5, max_side=640)
    refiner = None
    if measure_roll:
        try:
            refiner = MeshRefiner()
        except Exception as exc:  # pragma: no cover - depends on the machine
            print(f"note: roll not measured ({exc})", file=sys.stderr)
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise SystemExit(f"cannot open {video}")
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    ratios, offsets, misses = [], [], 0
    cx_rel, h_rel, rolls = [], [], []
    idx = 0
    while idx < max_frames:
        ok, frame = cap.read()
        if not ok:
            break
        faces = det.detect(frame)
        if not faces:
            misses += 1
        else:
            face = max(faces, key=lambda f: f.area)
            if refiner is not None:
                face = refiner.refine(frame, face)
                rolls.append(math.degrees(face.roll))
            ratio = face.eye_y / h
            ratios.append(ratio)
            offsets.append(ratio - anchor)
            cx_rel.append(face.eye_x / w)
            h_rel.append(face.h / h)
        idx += 1
    cap.release()
    if not ratios:
        return {"video": video, "frames": idx, "detected": 0, "error": "no face found in output"}
    out = {
        "video": video,
        "size": f"{w}x{h}",
        "fps": fps,
        "duration": round(total / fps, 3) if fps else None,
        "frames": idx,
        "detected": len(ratios),
        "misses": misses,
        "eye_line_mean": round(statistics.fmean(ratios), 4),
        "anchor": anchor,
        "mean_offset": round(statistics.fmean(offsets), 4),
        "max_abs_offset": round(max(abs(o) for o in offsets), 4),
        "stdev_offset": round(statistics.pstdev(offsets), 4),
    }
    if cx_rel:
        out["face_x_std"] = round(statistics.pstdev(cx_rel), 4)
        out["face_height_mean"] = round(statistics.fmean(h_rel), 4)
        out["face_height_std"] = round(statistics.pstdev(h_rel), 4)
    if rolls:
        out["roll_deg_mean"] = round(statistics.fmean(rolls), 2)
        out["roll_deg_std"] = round(statistics.pstdev(rolls), 2)
        out["roll_deg_max"] = round(max(abs(r) for r in rolls), 2)
    return out


def jitter(path_json: str) -> dict:
    with open(path_json, encoding="utf-8") as fh:
        data = json.load(fh)
    rows = data["frames"]
    if len(rows) < 3:
        return {"frames": len(rows)}
    dx = [abs(b["x"] - a["x"]) for a, b in zip(rows, rows[1:])]
    dy = [abs(b["y"] - a["y"]) for a, b in zip(rows, rows[1:])]
    return {
        "frames": len(rows),
        "mean_step_px": round(statistics.fmean(dx + dy), 3),
        "max_step_px": max(dx + dy),
        "direction_changes": sum(
            1
            for i in range(1, len(dx))
            if (dx[i] - dx[i - 1]) * (dx[i - 1] - dx[i - 2] if i > 1 else 0) < 0
        ),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--anchor", type=float, default=1 / 3)
    ap.add_argument("--model", default=None)
    ap.add_argument("--path-json", default=None, help="also report camera smoothness from an exported path")
    ap.add_argument("--roll", action="store_true", help="also measure the eye-line angle (needs onnxruntime)")
    args = ap.parse_args()
    result = check(args.video, args.anchor, args.model, measure_roll=args.roll)
    if args.path_json:
        result["camera"] = jitter(args.path_json)
    print(json.dumps(result, indent=2))
    if result.get("max_abs_offset", 1) > 0.08:
        print("warning: eye line drifts more than 8% of the frame height", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
