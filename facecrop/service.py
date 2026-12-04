"""HTTP wrapper around facecrop for the Vitar Edit web app.

Returns the camera path as JSON — never a re-encoded video. The browser applies
that path to the clip as keyframes, so nothing is uploaded twice and the original
footage is never replaced.

    uvicorn service:app --host 0.0.0.0 --port 8000

Endpoints
    GET  /            -> {"ok": true, "backends": ["yunet"]}
    POST /facecrop    -> multipart: file=<video>, aspect="9:16", zoom=3.2
                         returns {"ok": true, "path": {...facecrop JSON...}}
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from facecrop import pipeline, track
from facecrop.geometry import parse_anchor, parse_aspect
from facecrop.export import to_json

app = FastAPI(title="Vitar Edit facecrop")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_BYTES = 200 * 1024 * 1024  # 200 MB


@app.get("/")
def root():
    return {"ok": True, "backends": ["yunet"]}


@app.post("/facecrop")
async def facecrop(
    file: UploadFile = File(...),
    aspect: str = Form("9:16"),
    zoom: float = Form(3.2),
    anchor: str = Form("upper-third"),
    track_mode: str = Form("lock"),
):
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="empty upload")
    if len(raw) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="file too large")

    tmp_dir = tempfile.mkdtemp(prefix="facecrop-")
    src = Path(tmp_dir) / "input"
    src.write_bytes(raw)

    try:
        a = parse_aspect(aspect)
        anc = parse_anchor(anchor)
        opt = pipeline.Options(
            aspect=a,
            anchor=anc,
            zoom=zoom,
            # only the camera move is needed, so skip the video pipeline
            rotate=True,
            preview=False,
        )
        analysis = pipeline.analyze(str(src), opt)
        path = track.build_path(
            analysis.obs,
            analysis.width,
            analysis.height,
            analysis.fps,
            track.TrackOptions(
                aspect=a,
                anchor=anc,
                zoom=zoom,
                # "smooth" is a cinematic follow; "lock" mirrors the face exactly
                smooth=0.55 if track_mode == "smooth" else 0.12,
                rotate=True,
            ),
        )
    except Exception as exc:  # noqa: BLE001 - report, never crash the worker
        raise HTTPException(status_code=500, detail=f"analysis failed: {exc}") from exc

    payload = to_json(
        path,
        analysis.fps,
        extra={"source": {"width": analysis.width, "height": analysis.height, "fps": analysis.fps}},
    )
    return JSONResponse({"ok": True, "path": payload})
