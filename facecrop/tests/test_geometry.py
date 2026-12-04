"""Crop-window maths."""

from __future__ import annotations

import pytest

from facecrop.geometry import (
    Window,
    even,
    fit_window,
    max_crop_height,
    output_size,
    parse_anchor,
    parse_aspect,
    place,
)


def test_parse_aspect():
    assert parse_aspect("9:16") == pytest.approx(0.5625)
    assert parse_aspect("16:9") == pytest.approx(1.7777777, rel=1e-5)
    assert parse_aspect("1:1") == pytest.approx(1.0)
    assert parse_aspect("9x16") == pytest.approx(0.5625)
    assert parse_aspect(0.5625) == pytest.approx(0.5625)
    assert parse_aspect("0.8") == pytest.approx(0.8)
    for bad in ("0:0", "-9:16", "abc"):
        with pytest.raises(ValueError):
            parse_aspect(bad)


def test_parse_anchor():
    assert parse_anchor("upper-third") == pytest.approx(1 / 3)
    assert parse_anchor("center") == pytest.approx(0.5)
    assert parse_anchor(0.4) == pytest.approx(0.4)
    assert parse_anchor("0.25") == pytest.approx(0.25)
    for bad in (1.5, -0.1, "nonsense"):
        with pytest.raises(ValueError):
            parse_anchor(bad)


def test_even():
    assert even(101) == 102
    assert even(100) == 100
    assert even(1) == 2
    assert even(3.4) == 4


def test_fit_window_respects_source():
    # a very tall request on a wide source is limited by the source width
    w, h = fit_window(5000, 9 / 16, 1280, 720)
    assert (w, h) == (406, 720)  # 720 * 9/16 = 405 -> rounded up to even
    assert w % 2 == 0 and h % 2 == 0


def test_fit_window_portrait_source():
    w, h = fit_window(5000, 9 / 16, 1080, 1920)
    assert (w, h) == (1080, 1920)
    assert fit_window(5000, 9 / 16, 1079, 1919) == (1078, 1918)  # odd source never overflows
    assert max_crop_height(9 / 16, 1080, 1920) == 1920


def test_place_puts_eyes_on_anchor():
    win = place(960, 400, 560, 994, 1 / 3, 1920, 1080)
    assert win.w == 560 and win.h == 994
    assert (400 - win.y) == pytest.approx(994 / 3, abs=1)
    assert win.cx == pytest.approx(960, abs=1)


def test_place_clamps_at_edges():
    top = place(10, 5, 400, 600, 1 / 3, 1920, 1080)
    assert top.x == 0 and top.y == 0
    bottom = place(1919, 1079, 400, 600, 1 / 3, 1920, 1080)
    assert bottom.x == 1920 - 400
    assert bottom.y == 1080 - 600


def test_window_never_leaves_source():
    for ex in (-500, 0, 50, 960, 1900, 5000):
        for ey in (-500, 0, 40, 540, 1079, 5000):
            win = place(ex, ey, 300, 500, 1 / 3, 1920, 1080)
            assert 0 <= win.x <= 1920 - win.w
            assert 0 <= win.y <= 1080 - win.h


def test_output_size():
    assert output_size(560, 994, 9 / 16, None) == (560, 994)
    w, h = output_size(560, 994, 9 / 16, 1920)
    assert h == 1920 and w % 2 == 0 and abs(w - 1920 * 9 / 16) <= 2


def test_window_helpers():
    win = Window(10, 20, 100, 200)
    assert win.cx == 60 and win.cy == 120
    assert win.as_tuple() == (10, 20, 100, 200)
