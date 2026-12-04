# facecrop — AI camera tracking for video

Crops a video to any aspect ratio and drives the crop like a camera operator:
it follows the face's **position, size and angle**, so the subject stays pinned
and upright in frame while the background moves and rotates behind them. That is
the "camera tracking / face lock" effect used in Shorts, Reels and TikTok edits,
and it keeps the eye line on a fixed line (upper third by default).

Works on any video your editing app can decode (mp4, mov, mkv, avi, webm),
keeps the original audio, and exports the camera move as JSON / CSV / an FFmpeg
filter so you can also drive it inside your own timeline.

```
source                       camera tracking (lock)        smooth follow
+------------------+         +--------+                    +--------+
|      /\  head    |         | head   |  upright, pinned   | head   |  eased,
|     /  \ tilt    |  --->   | pinned |  background rolls  | drifts |  cinematic
|                  |         +--------+                    +--------+
```

## Install

```bash
pip install -r requirements.txt      # or: pip install .
```

Python 3.9+. Installs OpenCV, NumPy, `onnxruntime` and `imageio-ffmpeg` (a
bundled ffmpeg, so no system ffmpeg needed — if one is on PATH it is used).
Both models ship inside the package: YuNet for detection (230 kB) and a
478-point face mesh for the eye line and angle (4.7 MB).

## Command line

```bash
# camera tracking: face pinned, upright, exact 1:1 (default)
facecrop input.mp4 -o output.mp4

# same, but keep the horizon level (no rotation)
facecrop input.mp4 -o output.mp4 --no-rotate

# cinematic follow: eased motion instead of an exact mirror
facecrop input.mp4 -o output.mp4 --track-mode smooth

# square, eyes dead centre, wider crop
facecrop input.mp4 -o square.mp4 --aspect 1:1 --anchor center --zoom 2.8

# review: writes <output>_preview.mp4 with the (rotated) crop box drawn
facecrop input.mp4 -o out.mp4 --preview
```

Every run prints what it found:

```
  source     1280x720 @ 30.000 fps, 180 frames
  faces      180/180 frames (100.0%)
  crop       374x662 -> out 372x662
  motion     lock, rotate on, 180/180 frames with landmarks, camera roll -12.3..+8.5 deg
  wrote      out.mp4 (0.7 MB) in 17.7s
```

## Two tracking modes

| Mode | What the camera does | Use for |
|---|---|---|
| `lock` (default) | Copies the face exactly — position, size and angle, no easing. The face is rock-steady, the world moves. | face-lock / camera-tracking edits, CapCut-style reframes |
| `smooth` | Follows the same three values but eases into them, with a pan-speed cap and a dead zone. | cinematic reframes, interviews, podcast clips |

In both modes the eye line is held on the anchor, and the frame rotates about
**the eye point** — not the frame centre — so the subject never slides sideways
while the camera rolls.

## Use it from your app

```python
from facecrop import Options, reframe

result = reframe(
    "input.mp4",
    "output.mp4",
    Options(aspect="9:16", anchor="upper-third", zoom=3.2,
            track_mode="lock", rotate=True),
)
print(result.path.out_w, result.path.out_h)      # encoded size
for win, roll in zip(result.path.windows[:5], result.path.roll_deg[:5]):
    print(win.x, win.y, win.w, win.h, f"{roll:.2f} deg")   # per-frame crop + angle
```

Separate the passes when you want to re-render without re-analysing:

```python
from facecrop import Options, analyze, plan, render

analysis = analyze("input.mp4", Options())          # detection + landmarks
path = plan(analysis, Options(track_mode="smooth")) # try settings instantly
render(analysis, path, "output.mp4", Options())
```

Batch a folder:

```python
import glob, os
from facecrop import Options, reframe

for src in glob.glob("raw/*.mp4"):
    dst = os.path.join("shorts", os.path.basename(src))
    reframe(src, dst, Options(aspect="9:16", cache=dst + ".json"))
```

`cache=` stores the detections next to the output: change `zoom`, `anchor` or
`track_mode` and the re-render skips the AI passes entirely.

## Options

| Flag | Default | What it does |
|---|---|---|
| `--aspect` | `9:16` | Output shape: `9:16`, `1:1`, `16:9`, `4:5`, or any `W:H` / float |
| `--anchor` | `upper-third` | Eye-line position: `upper-third` (1/3), `center` (0.5), or `0.0`–`1.0` |
| `--track-mode` | `lock` | `lock` = exact mirror, `smooth` = eased follow |
| `--rotate` / `--no-rotate` | on | Roll the frame with the head (face stays upright) or keep the horizon level |
| `--zoom` | `3.2` | Crop height = zoom × face height. Smaller = wider shot |
| `--height` | auto | Force output height in px. Default keeps the crop's own size (no upscaling) |
| `--smooth` | 0.06 / 0.35 | Camera smoothing in seconds (lock / smooth default) |
| `--max-pan` | ∞ / 1.2 | Camera speed cap, crop-widths per second (lock / smooth default) |
| `--deadzone` | 0 / 0.004 | Ignore face moves smaller than this × crop width (smooth default) |
| `--max-fill` | `0.92` | Never crop taller than this share of the source, so the anchor stays reachable |
| `--landmarks` | `auto` | `mesh` for the 478-point model, `none` to skip it (no rotation) |
| `--landmark-every` | `1` | Run the landmark model every N detections (2 halves the cost) |
| `--dynamic-zoom` | on in lock | Let the crop breathe with the face size |
| `--detect-every` | `1` | Run detection every N frames, interpolating between |
| `--score` | `0.6` | Detection confidence threshold |
| `--crf` / `--preset` | `18` / `medium` | x264 quality and speed |
| `--preview` | off | Also write `<output>_preview.mp4` with the crop box drawn |
| `--export-json` / `--export-csv` / `--export-ffmpeg` | — | Save the camera move (including `roll`) for your editor |
| `--cache` | — | Reuse detections on the next run |
| `--dry-run` | off | Analyse and export only, no video |

## How it works

1. **Detect.** YuNet, a small CNN, finds faces on each frame (downscaled to
   640 px on the long side). A `PrimaryTracker` decides which face is "the
   subject": it keeps the face it was following, tolerates fast motion, and only
   switches to another person after they have been on screen for `0.8 s` and are
   clearly larger.
2. **Landmark.** The tracked face is cropped to a square and run through a
   478-point face mesh. It returns both eye centres, the eye-line angle (roll)
   and the interocular distance. YuNet's own 5 points are rotation-normalised —
   measured, they report ~0° at every tilt — so the mesh is what makes angle
   tracking possible.
3. **Plan.** The eye point becomes the camera target; interocular distance
   becomes the zoom (it does not grow when the head tilts, unlike an
   axis-aligned box); eye-line angle becomes the camera roll. In `lock` mode
   these are copied frame by frame, with only a ~2-frame filter to remove
   detector noise. In `smooth` mode the whole clip is known before rendering, so
   smoothing is *centred* (past **and** future frames) and the camera never
   trails. Short dropouts are interpolated; long ones hold, drift to centre and
   rejoin.
4. **Render.** Each frame is cut, rolled about the eye point, resized and piped
   into ffmpeg (H.264, `yuv420p`, `+faststart`) with the source audio re-muxed in
   one pass. The rotated crop is padded to its exact covering box, so no empty
   corners ever appear.

## Accuracy (measured, not estimated)

Re-detected in the rendered output with the same models:

| Clip | Result |
|---|---|
| 1920×1080, 10 s, 9:16, anchor 1/3 | eye line mean error **0.04 %** of frame height, worst frame 1.9 % |
| 1280×720, face moving ±250 px, 9:16 | mean **0.1 %**, worst 2.8 % |
| **Camera tracking: face tilting ±12°, moving, ±12 % zoom** | face x drift **0.3 %**, eye-line drift **0.6 %**, residual tilt **0.9°** (worst 2.8°) |
| Same clip with `--no-rotate` | residual tilt 8–12° (the head tilt is kept) |

Roll estimation was checked against synthetic rotations: error **≤ 2.4° for
tilts up to ±20°**, growing to ~7–15° at ±30° where the model regresses toward
the mean. Beyond ±25° the camera is clamped by `--max-roll`.

## Performance (measured in a 2-core Linux container)

| Input | Time |
|---|---|
| 1280×720, 8 s (240 frames), no landmarks | 11 s |
| 1280×720, 6 s (180 frames), with landmarks | 32 s |
| 1920×1080, 10 s (300 frames), with landmarks | ~60 s |

The mesh costs ~40 ms per frame; `--landmark-every 2` roughly halves that with
little visible difference on talking heads.

## Exports for your editor

* `--export-json` — `{fps, output:{width,height}, frames:[{frame,time,x,y,w,h,roll}]}`
* `--export-csv` — the same as keyframe rows with a timecode column
* `--export-ffmpeg` — one `crop` filter with interpolated `x`/`y` expressions
  (position and zoom; FFmpeg's `crop` cannot rotate — use the JSON for that)

## Tests

```bash
python -m pytest -q          # 35 tests: maths, tracking, rotation, encode, end-to-end
python examples/make_test_clip.py demo.mp4 --roll-amp 12 --zoom-amp 0.1
python tools/check.py demo_out.mp4 --roll   # measure your own output
```

`tools/check.py` re-detects faces in any rendered file and reports where the eye
line, the face position and the angle actually land.

## Honest limits

* **Yaw and pitch cannot be undone by a 2D crop.** If the head turns to profile,
  the frame still shows a profile; only position, size and in-plane angle are
  tracked.
* Roll accuracy is best within ±20°; past ±30° it degrades and the camera is
  clamped. For violent motion (headbanging, sports) `smooth` mode reads better.
* Faces must be visible: profile shots, heavy motion blur, masks and very dark
  footage reduce detection. With no face found the clip still renders a centred
  crop (never a crash) and prints `faces 0/…`.
* One subject at a time. For multi-cam or two-person interviews, run it per shot.
* Output resolution follows the crop, so a small face gives a small crop. Pass
  `--height 1920` for a fixed size (it upscales), or lower `--zoom` for more
  pixels.
* Models: YuNet (Apache-2.0, OpenCV Zoo) and the MediaPipe face landmark model
  (Apache-2.0). Check the licences for your own redistribution.

## Layout

```
facecrop/
  detect.py     YuNet detector, 478-point mesh refiner, PrimaryTracker
  geometry.py   aspect, anchor, window placement, clamping
  track.py      gap filling, centred smoothing, slew limiting, camera roll
  render.py     crop, rotation about the eye line, ffmpeg pipe, audio mux
  pipeline.py   analyze -> plan -> render, track-mode presets
  export.py     JSON / CSV / ffmpeg-filter exports
  cli.py        command line
  models/       yunet + face_landmarks_478.onnx
examples/       make_test_clip.py
tools/          check.py (verify an output)
tests/          35 tests
```
