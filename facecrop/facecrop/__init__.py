"""facecrop -- AI face-tracking auto-reframe.

    from facecrop import reframe, Options
    reframe("input.mp4", "output.mp4", Options(aspect="9:16", anchor="upper-third"))
"""

from .detect import Face, YuNetDetector, make_detector
from .geometry import Window, parse_anchor, parse_aspect
from .pipeline import Analysis, Options, Result, analyze, plan, reframe, render
from .track import Path, TrackOptions, build_path

__version__ = "1.1.0"
BUILD = "2026-12-04"

__all__ = [
    "Face",
    "YuNetDetector",
    "make_detector",
    "Window",
    "parse_anchor",
    "parse_aspect",
    "Analysis",
    "Options",
    "Result",
    "analyze",
    "plan",
    "reframe",
    "render",
    "Path",
    "TrackOptions",
    "build_path",
    "__version__",
    "BUILD",
]
