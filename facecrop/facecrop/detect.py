"""Face detection: YuNet (DNN, ships with the package) with a Haar fallback."""

from __future__ import annotations

import math
import os
from dataclasses import dataclass

import cv2
import numpy as np

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models")
DEFAULT_MODEL = os.path.join(MODEL_DIR, "face_detection_yunet_2023mar.onnx")
MESH_MODEL = os.path.join(MODEL_DIR, "face_landmarks_478.onnx")


@dataclass
class Face:
    """One detected face, in source pixels."""

    cx: float  # box centre x
    cy: float  # box centre y
    eye_x: float  # midpoint between the eyes
    eye_y: float  # eye line y
    w: float  # box width
    h: float  # box height
    roll: float = 0.0  # eye-line tilt in radians (positive = image-right eye lower)
    score: float = 0.0
    refined: bool = False  # True when the mesh model supplied the eyes and roll

    @property
    def area(self) -> float:
        return self.w * self.h


def _iou(a: Face, b: Face) -> float:
    ax1, ay1 = a.cx - a.w / 2, a.cy - a.h / 2
    ax2, ay2 = a.cx + a.w / 2, a.cy + a.h / 2
    bx1, by1 = b.cx - b.w / 2, b.cy - b.h / 2
    bx2, by2 = b.cx + b.w / 2, b.cy + b.h / 2
    ix = max(0.0, min(ax2, bx2) - max(ax1, bx1))
    iy = max(0.0, min(ay2, by2) - max(ay1, by1))
    inter = ix * iy
    union = a.area + b.area - inter
    return inter / union if union > 0 else 0.0


class YuNetDetector:
    """OpenCV YuNet: 5 landmarks (both eyes), ~230 kB model, CPU friendly."""

    name = "yunet"

    def __init__(
        self,
        model_path: str | None = None,
        score_threshold: float = 0.6,
        nms_threshold: float = 0.3,
        max_faces: int = 5,
        max_side: int = 640,
    ) -> None:
        path = model_path or DEFAULT_MODEL
        if not os.path.exists(path):
            raise FileNotFoundError(
                f"YuNet model not found at {path}. "
                "Re-download the package, or pass --model /path/to/face_detection_yunet_2023mar.onnx"
            )
        self.model_path = path
        self.score_threshold = float(score_threshold)
        self.nms_threshold = float(nms_threshold)
        self.max_faces = int(max_faces)
        self.max_side = int(max_side)
        self._det = None
        self._size: tuple[int, int] | None = None

    def _ensure(self, w: int, h: int):
        if self._det is None or self._size != (w, h):
            self._det = cv2.FaceDetectorYN.create(
                self.model_path,
                "",
                (w, h),
                self.score_threshold,
                self.nms_threshold,
                self.max_faces,
            )
            self._size = (w, h)
        return self._det

    def detect(self, frame: np.ndarray) -> list[Face]:
        h, w = frame.shape[:2]
        scale = min(1.0, self.max_side / float(max(h, w)))
        if scale < 1.0:
            small = cv2.resize(frame, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
        else:
            small = frame
        sh, sw = small.shape[:2]
        det = self._ensure(sw, sh)
        _, raw = det.detect(small)
        if raw is None:
            return []
        inv = 1.0 / scale
        faces: list[Face] = []
        for row in raw:
            x, y, bw, bh = (float(v) * inv for v in row[0:4])
            rex, rey = float(row[4]) * inv, float(row[5]) * inv
            lex, ley = float(row[6]) * inv, float(row[7]) * inv
            score = float(row[14])
            eye_x = (rex + lex) / 2.0
            eye_y = (rey + ley) / 2.0
            roll = math.atan2(ley - rey, lex - rex)
            faces.append(
                Face(
                    cx=x + bw / 2.0,
                    cy=y + bh / 2.0,
                    eye_x=eye_x,
                    eye_y=eye_y,
                    w=bw,
                    h=bh,
                    roll=roll,
                    score=score,
                )
            )
        return faces


class HaarDetector:
    """Fallback with no extra model file. Box only, so eyes are estimated."""

    name = "haar"

    def __init__(self, score_threshold: float = 0.6, **_: object) -> None:
        base = getattr(getattr(cv2, "data", None), "haarcascades", "")
        path = os.path.join(base, "haarcascade_frontalface_default.xml") if base else ""
        if not path or not os.path.exists(path):
            raise RuntimeError(
                "Haar cascades are not bundled with this OpenCV build; "
                "use the default YuNet detector instead."
            )
        self._cascade = cv2.CascadeClassifier(path)
        if self._cascade.empty():
            raise RuntimeError("could not load the Haar cascade")

    def detect(self, frame: np.ndarray) -> list[Face]:
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        boxes = self._cascade.detectMultiScale(gray, 1.15, 5, minSize=(40, 40))
        faces: list[Face] = []
        for x, y, bw, bh in boxes:
            faces.append(
                Face(
                    cx=x + bw / 2.0,
                    cy=y + bh / 2.0,
                    eye_x=x + bw / 2.0,
                    eye_y=y + 0.38 * bh,  # typical eye line inside a face box
                    w=float(bw),
                    h=float(bh),
                    roll=0.0,
                    score=1.0,
                )
            )
        return faces


def make_detector(kind: str = "yunet", **kwargs) -> object:
    kind = (kind or "yunet").lower()
    if kind == "yunet":
        return YuNetDetector(**kwargs)
    if kind == "haar":
        return HaarDetector(**kwargs)
    raise ValueError(f"unknown detector {kind!r} (use 'yunet' or 'haar')")


class MeshRefiner:
    """478-point face mesh (MediaPipe model, run through onnxruntime).

    YuNet's own landmarks are rotation-normalised, so they cannot report roll.
    This second model gives both eye centres and a trustworthy eye-line angle,
    which is what the camera rotation is driven from.
    """

    name = "mesh"
    # landmark indices in the 478-point mesh
    RIGHT_EYE = (33, 133)  # image-left eye
    LEFT_EYE = (362, 263)  # image-right eye
    IOD_TO_HEIGHT = 2.663  # face box height / interocular distance, measured
    EYE_IN_BOX = 0.347  # eye line position inside that box
    BOX_ASPECT = 0.78  # box width / height

    def __init__(self, model_path: str | None = None, size_mult: float = 1.5) -> None:
        try:
            import onnxruntime  # noqa: F401
        except ImportError as exc:  # pragma: no cover - depends on the machine
            raise RuntimeError(
                "landmark tracking needs onnxruntime: pip install onnxruntime"
            ) from exc
        path = model_path or MESH_MODEL
        if not os.path.exists(path):
            raise FileNotFoundError(f"landmark model not found at {path}")
        import onnxruntime as ort

        so = ort.SessionOptions()
        so.log_severity_level = 3
        self.sess = ort.InferenceSession(path, sess_options=so, providers=["CPUExecutionProvider"])
        self.iname = self.sess.get_inputs()[0].name
        self.size_mult = float(size_mult)

    def _roi(self, frame: np.ndarray, face: Face):
        h, w = frame.shape[:2]
        size = max(face.w, face.h) * self.size_mult
        cx, cy = face.cx, face.cy
        x0 = int(round(cx - size / 2.0))
        y0 = int(round(cy - size / 2.0))
        side = max(2, int(round(size)))
        patch = np.zeros((side, side, 3), np.uint8)
        xs, ys = max(0, x0), max(0, y0)
        xe, ye = min(w, x0 + side), min(h, y0 + side)
        if xe > xs and ye > ys:
            patch[ys - y0 : ye - y0, xs - x0 : xe - x0] = frame[ys:ye, xs:xe]
        return patch, x0, y0, side

    def landmarks(self, frame: np.ndarray, face: Face) -> np.ndarray:
        patch, x0, y0, side = self._roi(frame, face)
        crop = cv2.resize(patch, (256, 256), interpolation=cv2.INTER_LINEAR)
        rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB).astype(np.float32) / 127.5 - 1.0
        out = self.sess.run(None, {self.iname: rgb[None, ...]})[0]
        pts = out.reshape(-1, 3)[:, :2] / 256.0 * side
        pts += np.array([x0, y0], dtype=np.float32)
        return pts

    def refine(self, frame: np.ndarray, face: Face) -> Face:
        try:
            pts = self.landmarks(frame, face)
        except Exception:
            return face
        if pts.shape[0] < 478:
            return face
        a = (pts[self.RIGHT_EYE[0]] + pts[self.RIGHT_EYE[1]]) / 2.0
        b = (pts[self.LEFT_EYE[0]] + pts[self.LEFT_EYE[1]]) / 2.0
        if b[0] < a[0]:
            a, b = b, a
        dx, dy = float(b[0] - a[0]), float(b[1] - a[1])
        if abs(dx) < 1e-3:
            return face
        roll = math.atan2(dy, dx)
        if abs(roll) > math.radians(60):  # nonsense reading, keep the box estimate
            return face
        eye_x = (float(a[0]) + float(b[0])) / 2.0
        eye_y = (float(a[1]) + float(b[1])) / 2.0
        # Scale from the interocular distance: unlike the axis-aligned box it does
        # not grow when the head tilts, so the zoom stays steady.
        iod = math.hypot(dx, dy)
        h = self.IOD_TO_HEIGHT * iod if iod > 2.0 else face.h
        return Face(
            cx=eye_x,
            cy=eye_y + (0.5 - self.EYE_IN_BOX) * h,
            eye_x=eye_x,
            eye_y=eye_y,
            w=h * self.BOX_ASPECT,
            h=h,
            roll=roll,
            score=face.score,
            refined=True,
        )


class PrimaryTracker:
    """Decide which face the camera follows, frame to frame.

    - sticks with the current subject instead of hopping to whoever is largest
    - reports None while the subject is missing, so the path can hold or drift
    - only switches to another person after they have been seen for a while
    """

    def __init__(
        self,
        fps: float = 30.0,
        iou_keep: float = 0.25,
        switch_gain: float = 1.35,
        switch_after: float = 0.8,
    ) -> None:
        self.fps = fps if fps and fps > 0 else 30.0
        self.iou_keep = iou_keep
        self.switch_gain = switch_gain
        self.switch_frames = max(1, int(round(switch_after * self.fps)))
        self.current: Face | None = None
        self._challenger: Face | None = None
        self._streak = 0

    @staticmethod
    def _near(a: Face, b: Face) -> bool:
        """Same person test that survives fast motion between frames."""
        dist = math.hypot(a.cx - b.cx, a.cy - b.cy)
        return dist <= 1.2 * max(a.w, a.h, b.w, b.h)

    def _bump(self, face: Face) -> int:
        """Count consecutive frames a candidate has been in the same place."""
        if self._challenger is not None and self._near(face, self._challenger):
            self._streak += 1
        else:
            self._streak = 1
        self._challenger = face
        return self._streak

    def _adopt(self, face: Face) -> Face:
        self.current = face
        self._challenger, self._streak = None, 0
        return face

    def update(self, faces: list[Face]) -> Face | None:
        if not faces:
            self.current = None
            self._challenger, self._streak = None, 0
            return None
        if self.current is None:
            return self._adopt(max(faces, key=lambda f: f.area))

        match = max(faces, key=lambda f: _iou(f, self.current))
        if not (_iou(match, self.current) >= self.iou_keep or self._near(match, self.current)):
            # our subject is gone; switch only to someone who stays put for a while
            challenger = max(faces, key=lambda f: f.area)
            if self._bump(challenger) >= self.switch_frames:
                return self._adopt(challenger)
            return None

        self.current = match
        # our subject is here, but did someone clearly larger walk in and stay?
        challenger = max(faces, key=lambda f: f.area)
        if challenger is not match and challenger.area > self.switch_gain * match.area:
            if self._bump(challenger) >= self.switch_frames:
                return self._adopt(challenger)
        else:
            self._challenger, self._streak = None, 0
        return self.current
