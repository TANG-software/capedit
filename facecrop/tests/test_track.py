"""Camera path: smoothing, rate limiting, gaps, zoom."""

from __future__ import annotations

import numpy as np
import pytest

from facecrop.detect import Face
from facecrop.track import TrackOptions, build_path

SRC_W, SRC_H = 1920, 1080
FPS = 30.0


def face_at(cx: float, cy: float, h: float = 320.0) -> Face:
    return Face(cx=cx, cy=cy, eye_x=cx, eye_y=cy - 0.05 * h, w=h * 0.78, h=h, roll=0.0, score=0.95)


def test_no_faces_gives_centred_crop():
    opt = TrackOptions(aspect=9 / 16, anchor=1 / 3)
    path = build_path([None] * 60, SRC_W, SRC_H, FPS, opt)
    assert len(path.windows) == 60
    assert path.detected == 0
    assert all(w == path.windows[0] for w in path.windows)
    win = path.windows[0]
    assert win.cx == pytest.approx(SRC_W / 2, abs=1)
    assert win.y == 0  # a tall crop on a 1080p source starts at the top


def test_static_face_lands_on_anchor():
    opt = TrackOptions(aspect=9 / 16, anchor=1 / 3, smooth=0.35)
    obs = [face_at(900, 400)] * 60
    path = build_path(obs, SRC_W, SRC_H, FPS, opt)
    win = path.windows[-1]
    assert (400 - 0.05 * 320 - win.y) == pytest.approx(win.h / 3, abs=2)
    assert win.cx == pytest.approx(900, abs=2)
    assert path.detected == 60


def test_crop_respects_aspect_and_bounds():
    for aspect in (9 / 16, 1.0, 16 / 9, 4 / 5):
        opt = TrackOptions(aspect=aspect, anchor=1 / 3)
        path = build_path([face_at(100, 900)] * 30, SRC_W, SRC_H, FPS, opt)
        for win in path.windows:
            assert abs(win.w / win.h - aspect) < 0.02
            assert win.w % 2 == 0 and win.h % 2 == 0
            assert 0 <= win.x <= SRC_W - win.w
            assert 0 <= win.y <= SRC_H - win.h


def test_smoothing_removes_jitter():
    rng = np.random.default_rng(0)
    jitter = rng.normal(0, 6, 90)
    obs = [face_at(960 + jitter[i], 400 + jitter[i] * 0.5) for i in range(90)]
    raw = build_path(obs, SRC_W, SRC_H, FPS, TrackOptions(smooth=0.0, deadzone=0.0, max_pan=50))
    smooth = build_path(obs, SRC_W, SRC_H, FPS, TrackOptions(smooth=0.35, deadzone=0.0, max_pan=50))
    raw_steps = np.abs(np.diff([w.x for w in raw.windows]))
    smooth_steps = np.abs(np.diff([w.x for w in smooth.windows]))
    assert smooth_steps.std() < raw_steps.std() * 0.6


def test_rate_limit_caps_camera_speed():
    # the subject teleports: the camera must still pan at a sane speed
    obs = [face_at(200, 400)] * 15 + [face_at(1700, 400)] * 30
    opt = TrackOptions(smooth=0.2, max_pan=1.0, deadzone=0.0)
    path = build_path(obs, SRC_W, SRC_H, FPS, opt)
    cw = path.windows[0].w
    steps = np.abs(np.diff([w.x for w in path.windows]))
    assert steps.max() <= 1.0 * cw / FPS + 2
    assert path.windows[-1].cx > path.windows[14].cx + 300  # it is on its way

    long_obs = [face_at(200, 400)] * 15 + [face_at(1700, 400)] * 120
    long_path = build_path(long_obs, SRC_W, SRC_H, FPS, opt)
    assert long_path.windows[-1].cx > 1500  # given time, it arrives


def test_long_dropout_drifts_to_centre():
    obs = [face_at(300, 400)] * 20 + [None] * 90 + [face_at(300, 400)] * 20
    opt = TrackOptions(smooth=0.1, max_gap=0.5, max_pan=10.0, deadzone=0.0)
    path = build_path(obs, SRC_W, SRC_H, FPS, opt)
    mid = path.windows[65].cx
    assert mid > path.windows[19].cx + 200  # it moved back toward the middle
    assert path.detected == 40


def test_short_dropout_holds_position():
    obs = [face_at(300, 400)] * 20 + [None] * 6 + [face_at(310, 400)] * 20
    opt = TrackOptions(smooth=0.1, max_gap=1.0, max_pan=10.0, deadzone=0.0)
    path = build_path(obs, SRC_W, SRC_H, FPS, opt)
    assert abs(path.windows[23].cx - path.windows[19].cx) < 40


def test_dynamic_zoom_stays_bounded():
    obs = [face_at(900, 400, h=200 if i < 30 else 500) for i in range(60)]
    opt = TrackOptions(dynamic_zoom=True, smooth=0.2, max_pan=10.0, deadzone=0.0)
    path = build_path(obs, SRC_W, SRC_H, FPS, opt)
    heights = [w.h for w in path.windows]
    assert max(heights) <= SRC_H * 0.92 + 2
    assert min(heights) >= 96


def test_max_fill_leaves_headroom():
    opt = TrackOptions(zoom=10.0, max_fill=0.92)
    path = build_path([face_at(960, 500, h=400)] * 10, SRC_W, SRC_H, FPS, opt)
    assert path.windows[0].h <= SRC_H * 0.92 + 2


def test_rotate_tracks_head_angle():
    tilted = [Face(cx=900, cy=400, eye_x=900, eye_y=400, w=250, h=320, roll=0.1, score=0.9)] * 30
    path = build_path(tilted, SRC_W, SRC_H, FPS, TrackOptions(rotate=True, smooth=0.2))
    # crop_frame turns the picture by -angle, so the path stores -roll
    assert path.roll_deg[-1] == pytest.approx(-np.degrees(0.1), abs=0.6)
    off = build_path(tilted, SRC_W, SRC_H, FPS, TrackOptions(rotate=False))
    assert all(r == 0 for r in off.roll_deg)


def test_rotate_clamps_extreme_angles():
    crazy = [Face(cx=900, cy=400, eye_x=900, eye_y=400, w=250, h=320, roll=1.2, score=0.9)] * 10
    path = build_path(crazy, SRC_W, SRC_H, FPS, TrackOptions(rotate=True, max_roll=25))
    assert all(abs(r) <= 25 for r in path.roll_deg)


def test_lock_preset_mirrors_the_face():
    """Lock mode must place the crop exactly on the face every frame."""
    from facecrop.pipeline import Options, resolve_motion

    motion = resolve_motion(Options())
    assert motion["rotate"] is True and motion["dynamic_zoom"] is True
    assert motion["deadzone"] == 0.0 and motion["max_pan"] > 10

    obs = [face_at(300 + 12 * i, 380 + 4 * i) for i in range(30)]
    opt = TrackOptions(smooth=motion["smooth"], max_pan=motion["max_pan"],
                       deadzone=motion["deadzone"], dynamic_zoom=True, rotate=True)
    path = build_path(obs, SRC_W, SRC_H, FPS, opt)
    for i in (10, 20, 29):
        assert path.windows[i].cx == pytest.approx(obs[i].eye_x, abs=3)

    # a subject moving faster than the smooth-mode pan limit: lock keeps up, smooth lags
    fast_obs = [face_at(300 + 45 * i, 400) for i in range(30)]
    locked = build_path(fast_obs, SRC_W, SRC_H, FPS, opt)
    assert abs(locked.windows[29].cx - fast_obs[29].eye_x) < 4

    eased = resolve_motion(Options(track_mode="smooth"))
    slow = build_path(fast_obs, SRC_W, SRC_H, FPS,
                      TrackOptions(smooth=eased["smooth"], max_pan=eased["max_pan"],
                                   deadzone=eased["deadzone"]))
    lag = abs(slow.windows[29].cx - fast_obs[29].eye_x)
    assert lag > 100, f"smooth mode should trail a fast subject, lag was {lag:.0f}px"
