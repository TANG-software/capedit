"""End-to-end: real encode, then measure where the eyes actually land."""

from __future__ import annotations

import json
import os
import subprocess
import sys

import cv2
import numpy as np
import pytest

from facecrop import Options, analyze, plan, reframe
from conftest import make_clip
from facecrop.detect import YuNetDetector
from facecrop.render import has_audio, probe

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def eye_line_ratios(video: str, max_frames: int = 120) -> list[float]:
    det = YuNetDetector(score_threshold=0.5)
    cap = cv2.VideoCapture(video)
    h = cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    ratios, i = [], 0
    while i < max_frames:
        ok, frame = cap.read()
        if not ok:
            break
        faces = det.detect(frame)
        if faces:
            ratios.append(max(faces, key=lambda f: f.area).eye_y / h)
        i += 1
    cap.release()
    return ratios


def test_reframe_keeps_eyes_on_the_anchor(clip, tmp_path):
    out = str(tmp_path / "out.mp4")
    result = reframe(clip, out, Options(aspect="9:16", anchor="upper-third", landmarks="none"))
    assert os.path.exists(out) and os.path.getsize(out) > 0

    info = probe(out)
    assert info["width"] % 2 == 0 and info["height"] % 2 == 0
    assert abs(info["width"] / info["height"] - 9 / 16) < 0.02
    assert info["frames"] == pytest.approx(75, abs=2)
    assert info["fps"] == pytest.approx(30, abs=0.5)

    ratios = eye_line_ratios(out)
    assert len(ratios) > 60, "face should be found in nearly every output frame"
    mean = float(np.mean(ratios))
    assert abs(mean - 1 / 3) < 0.03, f"mean eye line {mean:.3f} is off the anchor"
    assert max(abs(r - 1 / 3) for r in ratios) < 0.10

    xs = [w.x for w in result.path.windows]
    steps = np.abs(np.diff(xs))
    assert steps.max() <= 0.06 * result.path.windows[0].w + 2


def test_other_aspects_and_forced_height(clip, tmp_path):
    for aspect, expect in (("1:1", 1.0), ("16:9", 16 / 9), ("4:5", 0.8)):
        out = str(tmp_path / f"a{expect:.2f}.mp4")
        reframe(clip, out, Options(aspect=aspect, height=480, landmarks="none"))
        info = probe(out)
        assert info["height"] == 480
        assert abs(info["width"] / info["height"] - expect) < 0.02


def test_cli_exports_and_dry_run(clip, tmp_path):
    out = str(tmp_path / "cli.mp4")
    js = str(tmp_path / "path.json")
    csv = str(tmp_path / "path.csv")
    ff = str(tmp_path / "crop.txt")
    cmd = [
        sys.executable, "-m", "facecrop", clip, "-o", out,
        "--aspect", "9:16", "--anchor", "0.4", "--zoom", "3.0",
        "--export-json", js, "--export-csv", csv, "--export-ffmpeg", ff, "--landmarks", "none", "-q",
    ]
    proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=300)
    assert proc.returncode == 0, proc.stderr[-1500:]
    assert os.path.getsize(out) > 0
    data = json.load(open(js))
    assert data["format"] == "facecrop-path"
    assert len(data["frames"]) == pytest.approx(75, abs=2)
    assert {"x", "y", "w", "h", "time"} <= set(data["frames"][0])
    rows = open(csv).read().strip().splitlines()
    assert rows[0].startswith("timecode,frame,time,x,y,w,h")
    assert len(rows) > 70
    assert open(ff).read().startswith("crop=w=")


def test_version_and_cache(clip, tmp_path):
    assert subprocess.run([sys.executable, "-m", "facecrop", "--version"], cwd=ROOT,
                          capture_output=True, text=True).stdout.strip().startswith("facecrop")

    cache = str(tmp_path / "det.json")
    out1 = str(tmp_path / "c1.mp4")
    out2 = str(tmp_path / "c2.mp4")
    reframe(clip, out1, Options(cache=cache, landmarks="none"))
    assert os.path.exists(cache)
    reframe(clip, out2, Options(cache=cache, landmarks="none"))
    a = analyze(clip, Options(landmarks="none"))
    p1, p2 = plan(a, Options()), plan(a, Options())
    assert [w.as_tuple() for w in p1.windows] == [w.as_tuple() for w in p2.windows]
    assert os.path.getsize(out2) > 0


def test_audio_is_preserved(tmp_path):
    src = str(tmp_path / "voiced.mp4")
    silent = str(tmp_path / "s.mp4")
    subprocess.run([sys.executable, os.path.join(ROOT, "examples", "make_test_clip.py"), silent,
                    "--seconds", "1.5", "--no-audio"], check=True, capture_output=True)
    import shutil
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        import imageio_ffmpeg
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", silent, "-f", "lavfi",
                    "-i", "sine=frequency=440:duration=1.5", "-c:v", "copy", "-c:a", "aac",
                    "-shortest", src], check=True)
    assert has_audio(src)
    out = str(tmp_path / "out_voiced.mp4")
    reframe(src, out, Options(landmarks="none"))
    assert has_audio(out), "the original audio track must survive the reframe"


def roll_and_position(video: str, max_frames: int = 120) -> dict:
    """Where the face actually sits, frame by frame, in the rendered output."""
    from facecrop.detect import MeshRefiner, YuNetDetector

    det = YuNetDetector(score_threshold=0.5)
    ref = MeshRefiner()
    cap = cv2.VideoCapture(video)
    w = cap.get(cv2.CAP_PROP_FRAME_WIDTH)
    h = cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    xs, rolls, ys = [], [], []
    i = 0
    while i < max_frames:
        ok, frame = cap.read()
        if not ok:
            break
        faces = det.detect(frame)
        if faces:
            face = ref.refine(frame, max(faces, key=lambda f: f.area))
            xs.append(face.eye_x / w)
            ys.append(face.eye_y / h)
            rolls.append(np.degrees(face.roll))
        i += 1
    cap.release()
    return {"x": xs, "y": ys, "roll": rolls}


def test_lock_mode_pins_position_and_angle(tmp_path):
    """Camera tracking: a moving, tilting head must come out steady and upright."""
    src = str(tmp_path / "tilt.mp4")
    make_clip(src, seconds=2.0, roll_amp=12.0, zoom_amp=0.10)
    out = str(tmp_path / "locked.mp4")
    reframe(src, out, Options(track_mode="lock", rotate=True))

    m = roll_and_position(out)
    assert len(m["roll"]) > 50
    assert np.std(m["roll"]) < 2.5, f"face still tilts: std {np.std(m['roll']):.2f} deg"
    assert max(abs(r) for r in m["roll"]) < 5.0
    assert np.std(m["x"]) < 0.02, "face slides sideways"
    assert np.std(m["y"]) < 0.02, "face bobs vertically"

    # without rotation the head tilt survives into the output
    flat = str(tmp_path / "flat.mp4")
    reframe(src, flat, Options(track_mode="lock", rotate=False))
    assert np.std(roll_and_position(flat)["roll"]) > 5.0
