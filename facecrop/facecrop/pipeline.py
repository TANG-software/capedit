"""End-to-end pipeline: analyse -> smooth -> render."""

from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass, field, asdict
from typing import Callable

import cv2
import numpy as np

from .detect import Face, MeshRefiner, PrimaryTracker, make_detector
from .geometry import parse_anchor, parse_aspect
from .render import crop_frame, has_audio, open_writer, probe, read_frames, window_corners
from .track import Path, TrackOptions, build_path

Progress = Callable[[str, float], None]


@dataclass
class Options:
    aspect: str | float = "9:16"
    anchor: str | float = "upper-third"
    zoom: float = 3.2
    height: int | None = None
    track_mode: str = "lock"  # "lock" = exact 1:1 mirror, "smooth" = eased
    rotate: bool = True
    landmarks: str = "auto"  # "auto" | "mesh" | "none"
    landmark_every: int = 1
    smooth: float | None = None
    max_pan: float | None = None
    deadzone: float | None = None
    dynamic_zoom: bool = False
    level_eyes: bool = False
    detect_every: int = 1
    detector: str = "yunet"
    model: str | None = None
    score: float = 0.6
    max_side: int = 640
    crf: int = 18
    preset: str = "medium"
    max_gap: float = 1.0
    max_fill: float = 0.92
    switch_after: float = 0.8
    preview: bool = False
    cache: str | None = None
    progress: Progress | None = None


@dataclass
class Analysis:
    source: str
    width: int
    height: int
    fps: float
    frames: int
    obs: list[Face | None] = field(default_factory=list)

    @property
    def detected(self) -> int:
        return sum(1 for f in self.obs if f is not None)

    @property
    def refined(self) -> int:
        return sum(1 for f in self.obs if f is not None and f.refined)


@dataclass
class Result:
    output: str
    path: Path
    analysis: Analysis
    seconds: float
    windows_export: dict | None = None


def _emit(opt: Options, msg: str, frac: float) -> None:
    if opt.progress:
        opt.progress(msg, max(0.0, min(1.0, frac)))


def _make_refiner(opt: Options):
    mode = (opt.landmarks or "auto").lower()
    if mode == "none":
        return None
    try:
        return MeshRefiner()
    except (RuntimeError, FileNotFoundError) as exc:
        if mode == "mesh":
            raise
        if opt.progress:
            opt.progress(f"no landmarks ({str(exc).splitlines()[0][:60]}), rotation off", 0.0)
        return None


def analyze(source: str, opt: Options) -> Analysis:
    cap, w, h, fps, count = read_frames(source)
    det = make_detector(opt.detector, model_path=opt.model, score_threshold=opt.score, max_side=opt.max_side)
    refiner = _make_refiner(opt)
    every = max(1, int(opt.detect_every))
    landmark_every = max(1, int(opt.landmark_every))
    obs: list[Face | None] = []
    tracker = PrimaryTracker(fps=fps, switch_after=opt.switch_after)
    previous: Face | None = None
    idx = 0
    started = time.time()
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if idx % every == 0:
            chosen = tracker.update(det.detect(frame))
            if chosen is not None and refiner is not None and (idx // every) % landmark_every == 0:
                chosen = refiner.refine(frame, chosen)
            if chosen is not None:
                previous = chosen
        else:
            chosen = previous  # hold the last decision between detections
        obs.append(chosen)
        idx += 1
        if idx % 60 == 0:
            total = count or idx
            _emit(opt, "analysing", 0.85 * min(1.0, idx / max(total, 1)))
    cap.release()
    if not obs:
        raise RuntimeError(f"no frames could be read from {source}")
    _emit(opt, "analysing", 0.85)
    return Analysis(source=source, width=w, height=h, fps=fps, frames=len(obs), obs=obs)


def _save_cache(analysis: Analysis, path: str) -> None:
    payload = {
        "source": os.path.abspath(analysis.source),
        "width": analysis.width,
        "height": analysis.height,
        "fps": analysis.fps,
        "frames": analysis.frames,
        "obs": [None if f is None else asdict(f) for f in analysis.obs],
    }
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(payload, fh)
    os.replace(tmp, path)


def _load_cache(analysis_source: str, path: str) -> Analysis | None:
    try:
        with open(path, encoding="utf-8") as fh:
            payload = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return None
    if payload.get("source") != os.path.abspath(analysis_source):
        return None
    obs = [None if f is None else Face(**f) for f in payload.get("obs", [])]
    return Analysis(
        source=analysis_source,
        width=payload["width"],
        height=payload["height"],
        fps=payload["fps"],
        frames=payload["frames"],
        obs=obs,
    )


def resolve_motion(opt: Options) -> dict:
    """Turn the user-facing mode into concrete path settings."""
    lock = (opt.track_mode or "lock").lower() == "lock"
    smooth = opt.smooth if opt.smooth is not None else (0.06 if lock else 0.35)
    return {
        "smooth": smooth,
        "deadzone": opt.deadzone if opt.deadzone is not None else (0.0 if lock else 0.004),
        "max_pan": opt.max_pan if opt.max_pan is not None else (50.0 if lock else 1.2),
        "dynamic_zoom": True if lock else opt.dynamic_zoom,
        "rotate": bool(opt.rotate),
    }


def plan(analysis: Analysis, opt: Options) -> Path:
    motion = resolve_motion(opt)
    track_opt = TrackOptions(
        aspect=parse_aspect(opt.aspect),
        anchor=parse_anchor(opt.anchor),
        zoom=opt.zoom,
        smooth=motion["smooth"],
        max_pan=motion["max_pan"],
        deadzone=motion["deadzone"],
        rotate=motion["rotate"],
        dynamic_zoom=motion["dynamic_zoom"],
        max_gap=opt.max_gap,
        max_fill=opt.max_fill,
    )
    return build_path(analysis.obs, analysis.width, analysis.height, analysis.fps, track_opt, out_h=opt.height)


def render(analysis: Analysis, path: Path, output: str, opt: Options) -> Result:
    started = time.time()
    cap, _, _, fps, _ = read_frames(analysis.source)
    out_w, out_h = path.out_w, path.out_h
    audio_from = analysis.source if has_audio(analysis.source) else None
    writer = open_writer(output, out_w, out_h, fps, audio_from, opt.crf, opt.preset)
    preview_writer = None
    if opt.preview:
        root, ext = os.path.splitext(output)
        preview_writer = open_writer(f"{root}_preview{ext or '.mp4'}", analysis.width, analysis.height, fps, None, opt.crf, "veryfast")

    idx = 0
    anchor = parse_anchor(opt.anchor)
    total = max(1, analysis.frames)
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            win = path.windows[idx] if idx < len(path.windows) else path.windows[-1]
            roll = path.roll_deg[idx] if idx < len(path.roll_deg) else 0.0
            writer.write(crop_frame(frame, win, roll, anchor))
            if preview_writer is not None:
                marked = frame.copy()
                colour = (0, 220, 60) if idx < len(analysis.obs) and analysis.obs[idx] is not None else (0, 140, 255)
                quad = window_corners(win, roll, anchor)
                cv2.polylines(marked, [quad], True, colour, 3)
                pivot = (int(win.cx), int(win.y + anchor * win.h))
                cv2.circle(marked, pivot, 5, (0, 220, 60), -1)
                preview_writer.write(marked)
            idx += 1
            if idx % 30 == 0:
                _emit(opt, "rendering", 0.85 + 0.15 * min(1.0, idx / total))
    finally:
        cap.release()
        writer.close()
        if preview_writer is not None:
            preview_writer.close()
    _emit(opt, "done", 1.0)
    return Result(output=output, path=path, analysis=analysis, seconds=time.time() - started)


def reframe(source: str, output: str, opt: Options | None = None) -> Result:
    opt = opt or Options()
    if not os.path.exists(source):
        raise FileNotFoundError(source)
    _emit(opt, "analysing", 0.0)
    analysis = None
    if opt.cache and os.path.exists(opt.cache):
        analysis = _load_cache(source, opt.cache)
        if analysis is not None:
            _emit(opt, "cache", 0.85)
    if analysis is None:
        analysis = analyze(source, opt)
        if opt.cache:
            _save_cache(analysis, opt.cache)
    path = plan(analysis, opt)
    os.makedirs(os.path.dirname(os.path.abspath(output)) or ".", exist_ok=True)
    return render(analysis, path, output, opt)
