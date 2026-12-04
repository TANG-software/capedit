"""Make a synthetic moving-face test clip, so you can try the tool without footage.

    python examples/make_test_clip.py out.mp4 [--seconds 8] [--face-frac 0.30]

The subject drifts across the frame the way a talking head does. Uses the
bundled public-domain sample photo, so there is nothing extra to install.
"""

from __future__ import annotations

import argparse
import math
import os
import shutil
import subprocess
import tempfile

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ASSET = os.path.join(os.path.dirname(HERE), "assets", "sample_face.jpg")
W, H = 1280, 720

# where the eye line sits inside assets/sample_face.jpg (measured once)
EYE_U, EYE_V = 0.4436, 0.2712


def portrait_sprite(face_frac: float = 0.30) -> tuple[np.ndarray, tuple[float, float]]:
    """Sample portrait scaled so the face is `face_frac` of the frame height."""
    crop = cv2.imread(ASSET)
    if crop is None:
        raise SystemExit(f"missing sample image: {ASSET}")
    face_h_px = 113.0  # face box height in the 512x512 original photo
    scale = (face_frac * H) / face_h_px
    size = (int(round(crop.shape[1] * scale)), int(round(crop.shape[0] * scale)))
    sprite = cv2.resize(crop, size, interpolation=cv2.INTER_CUBIC)
    return sprite, (EYE_U * size[0], EYE_V * size[1])


def build(path: str, seconds: float = 8.0, fps: int = 30, face_frac: float = 0.30,
          roll_amp: float = 0.0, zoom_amp: float = 0.0) -> str:
    sprite, (eye_x, eye_y) = portrait_sprite(face_frac)
    sh, sw = sprite.shape[:2]
    fourcc = cv2.VideoWriter_fourcc(*"mp4v") if hasattr(cv2, "VideoWriter_fourcc") else cv2.VideoWriter.fourcc(*"mp4v")
    writer = cv2.VideoWriter(path, fourcc, fps, (W, H))
    if not writer.isOpened():
        raise RuntimeError("cannot open writer")
    bg = np.zeros((H, W, 3), np.uint8)
    for y in range(H):
        bg[y, :] = (30 + y * 60 // H, 40, 70 - y * 30 // H)
    for i in range(int(seconds * fps)):
        t = i / fps
        frame = bg.copy()
        face_cx = W / 2 + 250 * math.sin(2 * math.pi * t / 6.0)
        face_cy = 0.36 * H + 25 * math.sin(2 * math.pi * t / 3.1)
        cur = sprite
        if zoom_amp:
            k = 1.0 + zoom_amp * math.sin(2 * math.pi * t / 2.5)
            cur = cv2.resize(sprite, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC)
        if roll_amp:
            ang = roll_amp * math.sin(2 * math.pi * t / 4.0)
            ch, cw = cur.shape[:2]
            m = cv2.getRotationMatrix2D((cw / 2.0, ch / 2.0), ang, 1.0)
            cur = cv2.warpAffine(cur, m, (cw, ch), borderMode=cv2.BORDER_REFLECT)
        sh2, sw2 = cur.shape[:2]
        x0 = int(face_cx - eye_x * sw2 / sw)
        y0 = int(face_cy - eye_y * sh2 / sh)
        xs, ys = max(0, x0), max(0, y0)
        xe, ye = min(W, x0 + sw2), min(H, y0 + sh2)
        frame[ys:ye, xs:xe] = cur[ys - y0 : ye - y0, xs - x0 : xe - x0]
        cv2.putText(frame, f"t={t:5.2f}s", (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 255), 2)
        writer.write(frame)
    writer.release()
    return path


def add_audio(video: str, seconds: float) -> str:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        try:
            import imageio_ffmpeg

            ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        except Exception:
            return video
    tmp = tempfile.mktemp(suffix=".mp4")
    subprocess.run(
        [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-i", video,
            "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
            "-c:v", "copy", "-c:a", "aac", "-shortest", tmp,
        ],
        check=True,
    )
    os.replace(tmp, video)
    return video


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("output")
    ap.add_argument("--seconds", type=float, default=8.0)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--face-frac", type=float, default=0.30, help="face height as a fraction of frame height")
    ap.add_argument("--roll-amp", type=float, default=0.0, help="head tilt amplitude in degrees")
    ap.add_argument("--zoom-amp", type=float, default=0.0, help="face size wobble, 0.15 = +-15%%")
    ap.add_argument("--no-audio", action="store_true")
    args = ap.parse_args()
    build(args.output, args.seconds, args.fps, args.face_frac, args.roll_amp, args.zoom_amp)
    if not args.no_audio:
        add_audio(args.output, args.seconds)
    print(f"wrote {args.output}")


if __name__ == "__main__":
    main()
