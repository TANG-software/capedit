"""Command line interface: facecrop input.mp4 -o output.mp4 --aspect 9:16"""

from __future__ import annotations

import argparse
import os
import sys

from . import BUILD, __version__
from .export import write_csv, write_ffmpeg_filter, write_json
from .geometry import parse_anchor, parse_aspect
from .pipeline import Options, analyze, plan, reframe, render


def _bar(msg: str, frac: float) -> None:
    width = 28
    filled = int(width * frac)
    sys.stderr.write(f"\r  {msg:<10} [{'#' * filled}{'-' * (width - filled)}] {frac * 100:5.1f}%")
    sys.stderr.flush()


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="facecrop",
        description="AI face-tracking auto-reframe: keeps the eyes on the anchor line while cropping.",
    )
    p.add_argument("input", help="source video (mp4, mov, mkv, avi, webm...)")
    p.add_argument("-o", "--output", help="output video path (default: <input>_9x16.mp4)")
    p.add_argument("--aspect", default="9:16", help="output aspect ratio: 9:16, 1:1, 16:9, 4:5 (default 9:16)")
    p.add_argument("--anchor", default="upper-third",
                   help="eye line position in the crop: center, upper-third, or 0.0-1.0 (default upper-third)")
    p.add_argument("--zoom", type=float, default=3.2, help="crop height = zoom x face height (default 3.2)")
    p.add_argument("--height", type=int, default=None, help="force output height in px (default: crop height)")
    p.add_argument("--track-mode", default="lock", choices=["lock", "smooth"],
                   help="lock = camera copies the face exactly (default); smooth = eased, cinematic")
    p.add_argument("--smooth", type=float, default=None,
                   help="camera smoothing in seconds (lock default 0.06, smooth default 0.35)")
    p.add_argument("--max-pan", type=float, default=None,
                   help="max camera speed, crop widths/second (lock: unlimited, smooth: 1.2)")
    p.add_argument("--max-fill", type=float, default=0.92,
                   help="never crop taller than this share of the source (default 0.92)")
    p.add_argument("--deadzone", type=float, default=None,
                   help="ignore moves smaller than this x crop width (smooth default 0.004)")
    p.add_argument("--rotate", dest="rotate", action="store_true", default=True,
                   help="roll the frame with the head so the face stays upright (default on)")
    p.add_argument("--no-rotate", dest="rotate", action="store_false",
                   help="keep the horizon level: track position and zoom only")
    p.add_argument("--landmarks", default="auto", choices=["auto", "mesh", "none"],
                   help="478-point mesh used for the eye line and angle (default auto)")
    p.add_argument("--landmark-every", type=int, default=1,
                   help="run the landmark model every N detections (default 1)")
    p.add_argument("--dynamic-zoom", action="store_true", help="let the crop breathe with the face size")
    p.add_argument("--level-eyes", action="store_true", help="alias of --rotate (kept for compatibility)")
    p.add_argument("--detect-every", type=int, default=1, help="run detection every N frames (default 1)")
    p.add_argument("--detector", default="yunet", choices=["yunet", "haar"], help="detection backend")
    p.add_argument("--model", default=None, help="path to a YuNet .onnx model")
    p.add_argument("--score", type=float, default=0.6, help="detection confidence threshold (default 0.6)")
    p.add_argument("--crf", type=int, default=18, help="x264 quality, lower is better (default 18)")
    p.add_argument("--preset", default="medium", help="x264 preset (default medium)")
    p.add_argument("--preview", action="store_true", help="also write <output>_preview.mp4 with the crop box drawn")
    p.add_argument("--export-json", default=None, help="write the camera path as JSON")
    p.add_argument("--export-csv", default=None, help="write the camera path as CSV keyframes")
    p.add_argument("--export-ffmpeg", default=None, help="write an ffmpeg crop filter reproducing the move")
    p.add_argument("--cache", default=None, help="cache detections here (re-render with new settings, instantly)")
    p.add_argument("--dry-run", action="store_true", help="analyse and export only, no video")
    p.add_argument("-q", "--quiet", action="store_true", help="no progress output")
    p.add_argument("-v", "--version", action="version", version=f"facecrop {__version__} (build {BUILD})")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    opt = Options(
        aspect=args.aspect,
        anchor=args.anchor,
        zoom=args.zoom,
        height=args.height,
        track_mode=args.track_mode,
        rotate=args.rotate or args.level_eyes,
        landmarks=args.landmarks,
        landmark_every=args.landmark_every,
        smooth=args.smooth,
        max_pan=args.max_pan,
        max_fill=args.max_fill,
        deadzone=args.deadzone,
        dynamic_zoom=args.dynamic_zoom,
        detect_every=args.detect_every,
        detector=args.detector,
        model=args.model,
        score=args.score,
        crf=args.crf,
        preset=args.preset,
        preview=args.preview,
        cache=args.cache,
        progress=None if args.quiet else _bar,
    )
    try:
        parse_aspect(args.aspect)
        parse_anchor(args.anchor)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    output = args.output
    if output is None:
        tag = str(args.aspect).replace(":", "x").replace(".", "p")
        root, ext = os.path.splitext(args.input)
        output = f"{root}_{tag}{ext or '.mp4'}"

    try:
        if args.dry_run:
            analysis = analyze(args.input, opt)
            path = plan(analysis, opt)
            result = None
        else:
            result = reframe(args.input, output, opt)
            analysis, path = result.analysis, result.path
    except (RuntimeError, FileNotFoundError, ValueError) as exc:
        print(f"\nerror: {exc}", file=sys.stderr)
        return 1

    fps = analysis.fps
    extra = {"source": os.path.abspath(args.input), "detector": args.detector}
    if args.export_json:
        write_json(args.export_json, path, fps, extra)
    if args.export_csv:
        write_csv(args.export_csv, path, fps)
    if args.export_ffmpeg:
        write_ffmpeg_filter(args.export_ffmpeg, path, fps)

    if not args.quiet:
        pct = 100.0 * path.detected / max(1, path.total)
        print()
        print(f"  source     {analysis.width}x{analysis.height} @ {fps:.3f} fps, {analysis.frames} frames")
        print(f"  faces      {path.detected}/{path.total} frames ({pct:.1f}%)")
        print(f"  crop       {path.windows[0].w}x{path.windows[0].h} -> out {path.out_w}x{path.out_h}")
        roll_on = any(abs(r) > 0.01 for r in path.roll_deg)
        extra = ""
        if roll_on:
            lo, hi = min(path.roll_deg), max(path.roll_deg)
            extra = f", camera roll {lo:+.1f}..{hi:+.1f} deg"
        print(f"  motion     {args.track_mode}, rotate {'on' if roll_on else 'off'}, "
              f"{analysis.refined}/{analysis.frames} frames with landmarks{extra}")
        if result is not None:
            size = os.path.getsize(result.output) / (1024 * 1024)
            print(f"  wrote      {result.output} ({size:.1f} MB) in {result.seconds:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
