"""Frame cropping, rotation and encoding."""

from __future__ import annotations

import math
import os

import cv2
import numpy as np
import pytest

from facecrop.geometry import Window
from facecrop.render import crop_frame, has_audio, open_writer, probe


def test_crop_is_an_exact_slice():
    frame = np.arange(200 * 300 * 3, dtype=np.uint8).reshape(200, 300, 3)
    win = Window(20, 30, 100, 80)
    out = crop_frame(frame, win)
    assert out.shape == (80, 100, 3)
    assert np.array_equal(out, frame[30:110, 20:120])


def test_crop_resizes_when_window_exceeds_frame():
    frame = np.zeros((100, 100, 3), np.uint8)
    out = crop_frame(frame, Window(0, 0, 200, 200))
    assert out.shape == (200, 200, 3)


def test_rotation_levels_the_eye_line():
    img = np.zeros((400, 400, 3), np.uint8)
    cv2.circle(img, (150, 180), 4, (255, 255, 255), -1)
    cv2.circle(img, (250, 200), 4, (255, 255, 255), -1)
    roll = math.degrees(math.atan2(200 - 180, 250 - 150))  # +11.31 deg
    out = crop_frame(img, Window(0, 0, 400, 400), -roll)  # -roll levels it
    gray = cv2.cvtColor(out, cv2.COLOR_BGR2GRAY)
    ys, xs = np.nonzero(gray > 100)
    left_y = ys[xs < xs.mean()].mean()
    right_y = ys[xs >= xs.mean()].mean()
    assert abs(right_y - left_y) < 1.5  # level after correction
    assert out.shape == (400, 400, 3)


def test_rotation_pivots_on_the_anchor():
    """The eye point must not slide sideways while the frame rolls."""
    img = np.zeros((400, 300, 3), np.uint8)
    anchor = 1 / 3
    win = Window(0, 0, 300, 400)
    eye = (150.0, anchor * 400)
    cv2.circle(img, (int(eye[0]), int(eye[1])), 3, (255, 255, 255), -1)
    for roll in (0.0, 8.0, -12.0):
        out = crop_frame(img, win, roll, anchor)
        gray = cv2.cvtColor(out, cv2.COLOR_BGR2GRAY)
        ys, xs = np.nonzero(gray > 100)
        assert abs(xs.mean() - eye[0]) < 2.0
        assert abs(ys.mean() - eye[1]) < 2.0


def test_rotation_has_no_empty_corners():
    """A rotated crop must not expose black borders (it samples past the frame)."""
    img = np.full((240, 240, 3), 90, np.uint8)
    win = Window(20, 20, 120, 200)
    for roll in (-20, -8, 0, 8, 20):
        out = crop_frame(img, win, roll, 1 / 3)
        assert out.min() >= 60, f"dark corner at roll {roll}"


def test_writer_roundtrip(tmp_path):
    out = str(tmp_path / "w.mp4")
    w, h, fps, n = 320, 240, 25.0, 12
    writer = open_writer(out, w, h, fps, None, 23, "veryfast")
    for i in range(n):
        writer.write(np.full((h, w, 3), i * 10 % 255, np.uint8))
    writer.close()
    assert os.path.getsize(out) > 0
    info = probe(out)
    assert (info["width"], info["height"]) == (w, h)
    assert info["frames"] == pytest.approx(n, abs=1)
    assert not has_audio(out)


def test_writer_accepts_wrong_size_frames(tmp_path):
    out = str(tmp_path / "w2.mp4")
    writer = open_writer(out, 160, 120, 10.0, None, 28, "veryfast")
    writer.write(np.zeros((100, 80, 3), np.uint8))
    writer.close()
    assert probe(out)["width"] == 160
