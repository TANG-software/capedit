"""Shared fixtures: a small synthetic clip with a moving face."""

from __future__ import annotations

import math
import os
import sys

import cv2
import numpy as np
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

ASSET = os.path.join(ROOT, "assets", "sample_face.jpg")
EYE_U, EYE_V = 0.4436, 0.2712  # eye position inside the sample portrait


def make_clip(path: str, seconds: float = 2.5, fps: int = 30, width: int = 1280,
              height: int = 720, face_frac: float = 0.30, motion: float = 200.0,
              roll_amp: float = 0.0, zoom_amp: float = 0.0) -> str:
    crop = cv2.imread(ASSET)
    assert crop is not None, f"missing {ASSET}"
    scale = (face_frac * height) / 113.0
    sprite = cv2.resize(crop, (int(round(crop.shape[1] * scale)), int(round(crop.shape[0] * scale))))
    sh, sw = sprite.shape[:2]
    eye_x, eye_y = EYE_U * sw, EYE_V * sh
    fourcc = cv2.VideoWriter_fourcc(*"mp4v") if hasattr(cv2, "VideoWriter_fourcc") else cv2.VideoWriter.fourcc(*"mp4v")
    writer = cv2.VideoWriter(path, fourcc, fps, (width, height))
    assert writer.isOpened()
    bg = np.full((height, width, 3), 60, np.uint8)
    for i in range(int(seconds * fps)):
        t = i / fps
        frame = bg.copy()
        cx = width / 2 + motion * math.sin(2 * math.pi * t / 4.0)
        cy = 0.36 * height + 15 * math.sin(2 * math.pi * t / 2.5)
        cur, ex_, ey_ = sprite, eye_x, eye_y
        if zoom_amp:
            k = 1.0 + zoom_amp * math.sin(2 * math.pi * t / 2.0)
            cur = cv2.resize(sprite, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC)
            ex_, ey_ = ex_ * k, ey_ * k
        if roll_amp:
            ch, cw = cur.shape[:2]
            m = cv2.getRotationMatrix2D((cw / 2.0, ch / 2.0), roll_amp * math.sin(2 * math.pi * t / 2.5), 1.0)
            cur = cv2.warpAffine(cur, m, (cw, ch), borderMode=cv2.BORDER_REFLECT)
        sh2, sw2 = cur.shape[:2]
        x0, y0 = int(cx - ex_), int(cy - ey_)
        xs, ys = max(0, x0), max(0, y0)
        xe, ye = min(width, x0 + sw2), min(height, y0 + sh2)
        frame[ys:ye, xs:xe] = cur[ys - y0 : ye - y0, xs - x0 : xe - x0]
        writer.write(frame)
    writer.release()
    return path


@pytest.fixture(scope="session")
def clip(tmp_path_factory) -> str:
    out = str(tmp_path_factory.mktemp("media") / "clip.mp4")
    return make_clip(out)
