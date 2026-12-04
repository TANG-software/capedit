"""Camera path: turn per-frame face observations into a smooth crop path.

Two-pass by design. Because the whole clip is known before rendering, the
smoothing kernel is *centred* (it looks at future frames too), so the camera
never lags behind the face the way a realtime tracker does.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .detect import Face
from .geometry import Window, even, fit_window, max_crop_height, place


@dataclass
class TrackOptions:
    aspect: float = 9 / 16
    anchor: float = 1 / 3
    zoom: float = 3.2  # crop height = zoom x face height
    smooth: float = 0.35  # seconds of smoothing (0 = follow exactly)
    max_pan: float = 1.2  # max camera speed, in crop-widths per second
    deadzone: float = 0.004  # ignore moves smaller than this fraction of crop width
    dynamic_zoom: bool = False
    rotate: bool = False
    level_eyes: bool = False  # kept as an alias of rotate
    max_roll: float = 25.0  # degrees; beyond this a tilt reading is treated as noise
    max_gap: float = 1.0  # seconds of missing face before drifting to centre
    min_crop: float = 96.0
    max_fill: float = 0.92  # never crop taller than this share of the source, so the anchor stays reachable


@dataclass
class Path:
    """Smoothed camera path, one entry per frame."""

    windows: list[Window]
    crop_h: float
    out_w: int
    out_h: int
    roll_deg: list[float] = field(default_factory=list)
    detected: int = 0
    total: int = 0

    def to_records(self, fps: float) -> list[dict]:
        rows = []
        for i, win in enumerate(self.windows):
            rows.append(
                {
                    "frame": i,
                    "time": round(i / fps, 6) if fps else 0.0,
                    "x": win.x,
                    "y": win.y,
                    "w": win.w,
                    "h": win.h,
                    "roll": round(self.roll_deg[i], 4) if self.roll_deg else 0.0,
                }
            )
        return rows


def _gaussian_smooth(values: np.ndarray, sigma: float) -> np.ndarray:
    """Centred Gaussian blur over a 1-D series, edge-padded (no scipy needed)."""
    if sigma <= 0.35 or values.size < 3:
        return values.astype(np.float64)
    radius = max(1, int(round(sigma * 3.0)))
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    v = values.astype(np.float64)
    if v.size >= 3:
        # extrapolate the ends linearly: edge padding would drag a moving face
        # back toward its last position on the final frames
        head = v[0] - (v[1] - v[0]) * np.arange(radius, 0, -1)
        tail = v[-1] + (v[-1] - v[-2]) * np.arange(1, radius + 1)
        padded = np.concatenate([head, v, tail])
    else:
        padded = np.pad(v, radius, mode="edge")
    return np.convolve(padded, kernel, mode="same")[radius:-radius]


def _median_filter(values: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0 or values.size < 3:
        return values.astype(np.float64)
    padded = np.pad(values.astype(np.float64), radius, mode="edge")
    window = np.lib.stride_tricks.sliding_window_view(padded, 2 * radius + 1)
    return np.median(window, axis=-1)


def _smoothstep(u: np.ndarray) -> np.ndarray:
    return u * u * (3.0 - 2.0 * u)


def _fill_gaps(
    values: np.ndarray, valid: np.ndarray, fps: float, max_gap: float, centre: float
) -> np.ndarray:
    """Interpolate short dropouts; long ones hold, drift to centre, then rejoin."""
    idx = np.flatnonzero(valid)
    if idx.size == 0:
        return values
    filled = np.interp(np.arange(values.size), idx, values[idx])
    if idx.size == values.size:
        return filled
    run_start = None
    for i in range(values.size + 1):
        missing = i < values.size and not valid[i]
        if missing and run_start is None:
            run_start = i
        elif not missing and run_start is not None:
            run_end = i
            if (run_end - run_start) > max_gap * fps:
                before = values[run_start - 1] if run_start > 0 else centre
                after = values[run_end] if run_end < values.size else centre
                u = np.linspace(0.0, 1.0, run_end - run_start + 2)[1:-1]
                half = u < 0.5
                vals = np.empty_like(u)
                vals[half] = before + (centre - before) * _smoothstep(u[half] * 2.0)
                vals[~half] = centre + (after - centre) * _smoothstep((u[~half] - 0.5) * 2.0)
                filled[run_start:run_end] = vals
            run_start = None
    return filled


def _rate_limit(target: np.ndarray, max_step: float, deadzone: float) -> np.ndarray:
    """Causal slew limiter + dead zone: no whip pans, no micro-jitter."""
    out = np.empty_like(target)
    current = float(target[0]) if target.size else 0.0
    for i, want in enumerate(target):
        if abs(want - current) < deadzone:
            pass  # inside the dead zone: hold the camera still
        else:
            step = want - current
            limit = max_step
            current += max(-limit, min(limit, step))
        out[i] = current
    return out


def build_path(
    obs: list[Face | None],
    src_w: int,
    src_h: int,
    fps: float,
    opt: TrackOptions,
    out_h: int | None = None,
) -> Path:
    n = len(obs)
    fps = fps if fps and fps > 0 else 30.0
    ch_max = max_crop_height(opt.aspect, src_w, src_h) * max(0.2, min(1.0, opt.max_fill))

    if n == 0:
        cw, ch = fit_window(ch_max, opt.aspect, src_w, src_h)
        return Path([], float(ch), cw, ch, [], 0, 0)

    valid = np.array([f is not None for f in obs], dtype=bool)
    n_valid = int(valid.sum())

    if n_valid == 0:
        # nothing found anywhere: plain centred crop, clip still renders
        cw, ch = fit_window(ch_max, opt.aspect, src_w, src_h)
        win = place(src_w / 2.0, ch * opt.anchor, cw, ch, opt.anchor, src_w, src_h)
        return Path([win] * n, float(ch), cw, ch, [0.0] * n, 0, n)

    face_h = np.array([obs[i].h if obs[i] is not None else np.nan for i in range(n)], dtype=np.float64)
    eye_x = np.array([obs[i].eye_x if obs[i] is not None else np.nan for i in range(n)], dtype=np.float64)
    eye_y = np.array([obs[i].eye_y if obs[i] is not None else np.nan for i in range(n)], dtype=np.float64)
    roll = np.array([obs[i].roll if obs[i] is not None else np.nan for i in range(n)], dtype=np.float64)

    base_face_h = float(np.median(face_h[valid]))
    base_crop_h = min(max(base_face_h * opt.zoom, opt.min_crop), ch_max)

    eye_x = _fill_gaps(eye_x, valid, fps, opt.max_gap, src_w / 2.0)
    eye_y = _fill_gaps(eye_y, valid, fps, opt.max_gap, src_h / 2.0)
    roll = _fill_gaps(roll, valid, fps, opt.max_gap, 0.0)

    sigma = max(0.0, opt.smooth) * fps
    sx = _gaussian_smooth(eye_x, sigma)
    sy = _gaussian_smooth(eye_y, sigma)
    if opt.dynamic_zoom:
        zoom_h = np.array([(obs[i].h * opt.zoom) if obs[i] is not None else np.nan for i in range(n)])
        zoom_h = _fill_gaps(zoom_h, valid, fps, opt.max_gap, base_crop_h)
        radius = max(1, int(round(fps * min(0.3, max(0.05, opt.smooth)))))
        zoom_h = np.clip(_median_filter(zoom_h, radius), opt.min_crop, ch_max)
        zoom_h = _gaussian_smooth(zoom_h, sigma)
    else:
        zoom_h = np.full(n, base_crop_h)

    cw, ch0 = fit_window(base_crop_h, opt.aspect, src_w, src_h)
    max_step = opt.max_pan * cw / fps
    deadzone_px = opt.deadzone * cw
    sx = _rate_limit(sx, max_step, deadzone_px)
    sy = _rate_limit(sy, max_step, deadzone_px)

    windows: list[Window] = []
    for i in range(n):
        if opt.dynamic_zoom:
            fw, fh = fit_window(float(zoom_h[i]), opt.aspect, src_w, src_h)
        else:
            fw, fh = cw, ch0
        windows.append(place(float(sx[i]), float(sy[i]), fw, fh, opt.anchor, src_w, src_h))

    # Camera rotation: getRotationMatrix2D(+roll) turns the frame so a face tilted
    # by `roll` comes out upright (see tests/test_render.py::test_rotation_levels_eye_line),
    # i.e. the camera rolls exactly with the head.
    rolls: list[float] = []
    want_rotate = opt.rotate or opt.level_eyes
    if want_rotate:
        # crop_frame turns the picture by -angle, so a face tilted by `roll`
        # comes out upright when we hand it -roll (see test_rotation_levels_eye_line).
        raw = -np.degrees(roll)
        smooth_roll = _gaussian_smooth(raw, sigma)
        rolls = [float(max(-opt.max_roll, min(opt.max_roll, r))) for r in smooth_roll]
    else:
        rolls = [0.0] * n

    final_h = float(np.median([w.h for w in windows]))
    final_w = int(round(final_h * opt.aspect))
    ow, oh = cw, ch0
    if out_h is not None:
        oh = even(out_h)
        ow = even(oh * opt.aspect)
    else:
        oh = even(final_h)
        ow = even(final_h * opt.aspect)
    return Path(windows, final_h, ow, oh, rolls, n_valid, n)
