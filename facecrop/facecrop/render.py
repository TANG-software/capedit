"""Frame extraction, crop, and encoding (H.264 + original audio)."""

from __future__ import annotations

import math
import os
import re
import shutil
import subprocess
from typing import Callable, Iterable

import cv2
import numpy as np

from .geometry import Window


def _ffmpeg_bin() -> str | None:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def has_audio(path: str, ffmpeg: str | None = None) -> bool:
    ffmpeg = ffmpeg or _ffmpeg_bin()
    if not ffmpeg:
        return False
    try:
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-i", path],
            capture_output=True,
            text=True,
            timeout=60,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return bool(re.search(r"Stream #\d+:\d+.*: Audio:", proc.stderr))


class FfmpegWriter:
    """Pipes raw BGR frames into libx264 and muxes the original audio track."""

    def __init__(
        self,
        path: str,
        width: int,
        height: int,
        fps: float,
        crf: int = 18,
        preset: str = "medium",
        audio_from: str | None = None,
    ) -> None:
        ffmpeg = _ffmpeg_bin()
        if not ffmpeg:
            raise RuntimeError("ffmpeg not found (pip install imageio-ffmpeg, or install ffmpeg)")
        self.path = path
        self.width = width
        self.height = height
        cmd = [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "bgr24",
            "-s",
            f"{width}x{height}",
            "-r",
            f"{fps:.6f}",
            "-i",
            "pipe:0",
        ]
        if audio_from:
            cmd += ["-i", audio_from, "-map", "0:v:0", "-map", "1:a:0?", "-c:a", "aac", "-b:a", "192k"]
        cmd += [
            "-c:v",
            "libx264",
            "-preset",
            preset,
            "-crf",
            str(crf),
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
        ]
        if audio_from:
            cmd += ["-shortest"]
        cmd += [path]
        self.cmd = cmd
        self.proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        self.frames = 0

    def write(self, frame_bgr: np.ndarray) -> None:
        if frame_bgr.shape[1] != self.width or frame_bgr.shape[0] != self.height:
            frame_bgr = cv2.resize(frame_bgr, (self.width, self.height), interpolation=cv2.INTER_AREA)
        if frame_bgr.shape[2] == 4:
            frame_bgr = frame_bgr[:, :, :3]
        assert self.proc.stdin is not None
        self.proc.stdin.write(np.ascontiguousarray(frame_bgr, dtype=np.uint8).tobytes())
        self.frames += 1

    def close(self) -> None:
        if self.proc.stdin and not self.proc.stdin.closed:
            self.proc.stdin.close()
        err = b""
        if self.proc.stderr is not None:
            err = self.proc.stderr.read()
            self.proc.stderr.close()
        code = self.proc.wait()
        if code != 0:
            raise RuntimeError(f"ffmpeg failed (exit {code}): {err.decode('utf-8', 'replace')[-800:]}")


class CvWriter:
    """Last-resort writer when ffmpeg is unavailable: video only, no audio."""

    def __init__(self, path: str, width: int, height: int, fps: float, **_: object) -> None:
        fourcc = getattr(cv2, "VideoWriter_fourcc", None)
        if fourcc is None:
            fourcc = cv2.VideoWriter.fourcc
        self.writer = cv2.VideoWriter(path, fourcc(*"mp4v"), fps, (width, height))
        if not self.writer.isOpened():
            raise RuntimeError(f"could not open {path} for writing")
        self.width, self.height, self.frames = width, height, 0

    def write(self, frame_bgr: np.ndarray) -> None:
        if frame_bgr.shape[1] != self.width or frame_bgr.shape[0] != self.height:
            frame_bgr = cv2.resize(frame_bgr, (self.width, self.height), interpolation=cv2.INTER_AREA)
        self.writer.write(frame_bgr)
        self.frames += 1

    def close(self) -> None:
        self.writer.release()


def open_writer(path: str, width: int, height: int, fps: float, audio_from: str | None, crf: int, preset: str):
    if _ffmpeg_bin():
        return FfmpegWriter(path, width, height, fps, crf=crf, preset=preset, audio_from=audio_from)
    return CvWriter(path, width, height, fps)


def window_corners(win: Window, roll_deg: float = 0.0, anchor: float = 0.5):
    """The crop rectangle's four corners in source pixels, including the roll."""
    th = math.radians(roll_deg)
    cos_t, sin_t = math.cos(th), math.sin(th)
    pivot = np.array([win.w / 2.0, anchor * win.h])
    corners = np.array([[0.0, 0.0], [win.w, 0.0], [win.w, win.h], [0.0, win.h]])
    rel = corners - pivot
    rot = np.stack(
        [rel[:, 0] * cos_t - rel[:, 1] * sin_t, rel[:, 0] * sin_t + rel[:, 1] * cos_t], axis=1
    ) + pivot
    rot[:, 0] += win.x
    rot[:, 1] += win.y
    return rot.astype(np.int32)


def crop_frame(
    frame: np.ndarray, win: Window, roll_deg: float = 0.0, anchor: float = 0.5
) -> np.ndarray:
    """Cut the window out; optionally roll the frame about the eye line."""
    fh, fw = frame.shape[:2]
    x, y = max(0, win.x), max(0, win.y)
    w = min(win.w, fw - x)
    h = min(win.h, fh - y)
    if w <= 0 or h <= 0:
        return np.zeros((win.h, win.w, 3), dtype=np.uint8)
    if abs(roll_deg) < 0.05:
        out = frame[y : y + h, x : x + w]
        if out.shape[1] != win.w or out.shape[0] != win.h:
            out = cv2.resize(out, (win.w, win.h), interpolation=cv2.INTER_LINEAR)
        return out
    # Rotate about the eye line, not the frame centre, so the subject stays
    # pinned while the world tilts around them (this is what "camera tracking"
    # looks like in CapCut). Work out the padded canvas that holds the rotated
    # crop exactly, so no empty corners appear.
    th = math.radians(roll_deg)
    cos_t, sin_t = math.cos(th), math.sin(th)
    pivot = np.array([win.w / 2.0, anchor * win.h])
    corners = np.array([[0.0, 0.0], [win.w, 0.0], [win.w, win.h], [0.0, win.h]])
    rel = corners - pivot
    rot = np.stack(
        [rel[:, 0] * cos_t - rel[:, 1] * sin_t, rel[:, 0] * sin_t + rel[:, 1] * cos_t], axis=1
    ) + pivot
    pad_left = int(math.ceil(max(0.0, -rot[:, 0].min()))) + 1
    pad_right = int(math.ceil(max(0.0, rot[:, 0].max() - win.w))) + 1
    pad_top = int(math.ceil(max(0.0, -rot[:, 1].min()))) + 1
    pad_bottom = int(math.ceil(max(0.0, rot[:, 1].max() - win.h))) + 1
    ex = win.w + pad_left + pad_right
    ey = win.h + pad_top + pad_bottom
    pivot_canvas = (pivot[0] + pad_left, pivot[1] + pad_top)
    mat = cv2.getRotationMatrix2D(pivot_canvas, roll_deg, 1.0)
    # mat maps destination -> source; line the canvas up with the crop window
    mat[0, 2] += win.x - pad_left
    mat[1, 2] += win.y - pad_top
    rotated = cv2.warpAffine(
        frame,
        mat,
        (ex, ey),
        flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
        borderMode=cv2.BORDER_REFLECT_101,
    )
    out = rotated[pad_top : pad_top + win.h, pad_left : pad_left + win.w]
    if out.shape[1] != win.w or out.shape[0] != win.h:
        out = cv2.resize(out, (win.w, win.h), interpolation=cv2.INTER_LINEAR)
    return out


def read_frames(path: str) -> tuple[cv2.VideoCapture, int, int, float, int]:
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise RuntimeError(f"cannot open video: {path}")
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
    if not (fps and fps == fps) or fps <= 0 or fps > 240:
        fps = 30.0
    count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    return cap, w, h, fps, count


def probe(path: str) -> dict:
    cap, w, h, fps, count = read_frames(path)
    cap.release()
    return {"width": w, "height": h, "fps": fps, "frames": count, "duration": count / fps if fps else 0.0}
