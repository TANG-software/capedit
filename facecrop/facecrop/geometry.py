"""Crop-window maths: aspect ratio, zoom, eye anchor, clamping.

All coordinates are in *source* pixels, origin top-left, y down.
"""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Window:
    """A crop rectangle in source pixels."""

    x: int
    y: int
    w: int
    h: int

    @property
    def cx(self) -> float:
        return self.x + self.w / 2.0

    @property
    def cy(self) -> float:
        return self.y + self.h / 2.0

    def as_tuple(self) -> tuple[int, int, int, int]:
        return (self.x, self.y, self.w, self.h)


def parse_aspect(spec) -> float:
    """'9:16', '16:9', '1:1', '0.5625' or 0.5625 -> width/height ratio."""
    if isinstance(spec, (int, float)):
        value = float(spec)
        if value <= 0:
            raise ValueError("aspect must be positive")
        return value
    text = str(spec).strip().lower().replace("x", ":").replace("/", ":")
    if ":" in text:
        left, right = text.split(":")[:2]
        w, h = float(left), float(right)
        if w <= 0 or h <= 0:
            raise ValueError(f"bad aspect ratio: {spec!r}")
        return w / h
    value = float(text)
    if value <= 0:
        raise ValueError(f"bad aspect ratio: {spec!r}")
    return value


NAMED_ANCHORS = {
    "center": 0.5,
    "centre": 0.5,
    "middle": 0.5,
    "upper-third": 1.0 / 3.0,
    "upper_third": 1.0 / 3.0,
    "third": 1.0 / 3.0,
    "thirds": 1.0 / 3.0,
    "top": 0.25,
}


def parse_anchor(spec) -> float:
    """Where the eye line sits inside the crop, 0 = top edge, 1 = bottom edge."""
    if isinstance(spec, (int, float)):
        value = float(spec)
    else:
        text = str(spec).strip().lower()
        if text in NAMED_ANCHORS:
            return NAMED_ANCHORS[text]
        value = float(text)
    if not 0.0 <= value <= 1.0:
        raise ValueError("anchor must be between 0.0 (top) and 1.0 (bottom)")
    return value


def even(value: float, minimum: int = 2) -> int:
    """Nearest even integer >= minimum (encoders want even dimensions)."""
    n = int(round(value))
    if n % 2:
        n += 1
    return max(minimum, n)


def max_crop_height(aspect: float, src_w: int, src_h: int) -> float:
    """Tallest crop of this aspect that still fits inside the source."""
    return min(float(src_h), float(src_w) / aspect)


def fit_window(crop_h: float, aspect: float, src_w: int, src_h: int) -> tuple[int, int]:
    """Clamp a requested crop height to the source, return even (w, h)."""
    limit = max_crop_height(aspect, src_w, src_h)
    ch = min(float(crop_h), limit)
    ch = max(ch, 2.0)
    cw = ch * aspect
    if cw > src_w:  # defensive; cannot happen with the limit above
        cw = float(src_w)
        ch = cw / aspect
    # round to even, then make sure rounding never pushes past the source
    out_w, out_h = even(cw), even(ch)
    out_w = min(out_w, src_w - (src_w % 2))
    out_h = min(out_h, src_h - (src_h % 2))
    return out_w, out_h


def place(
    eye_x: float,
    eye_y: float,
    cw: int,
    ch: int,
    anchor: float,
    src_w: int,
    src_h: int,
) -> Window:
    """Put the eye line at `anchor` of the crop height, centred horizontally."""
    x = eye_x - cw / 2.0
    y = eye_y - anchor * ch
    x = min(max(x, 0.0), float(src_w - cw))
    y = min(max(y, 0.0), float(src_h - ch))
    ix, iy = int(round(x)), int(round(y))
    ix = min(max(ix, 0), src_w - cw)
    iy = min(max(iy, 0), src_h - ch)
    return Window(ix, iy, cw, ch)


def output_size(cw: int, ch: int, aspect: float, height: int | None) -> tuple[int, int]:
    """Final encoded size. height=None keeps the crop's own size (no upscale)."""
    if height is None:
        return cw, ch
    out_h = even(height)
    out_w = even(out_h * aspect)
    return out_w, out_h


def roll_to_degrees(roll: float, limit: float = 15.0) -> float:
    """Eye-line tilt in degrees, clamped so a bad landmark cannot spin the shot."""
    deg = math.degrees(roll)
    return max(-limit, min(limit, deg))
