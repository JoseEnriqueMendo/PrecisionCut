"""Video API routes — probe, proxy generation (async+SSE), waveform, thumbnails."""

import asyncio
import hashlib
import json
import logging
import os
import shutil
import tempfile
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from ffmpeg.probe import extract_metadata
from ffmpeg.progress import parse_progress_block, estimate_progress, estimate_eta

logger = logging.getLogger("precisioncut.video")
router = APIRouter()

PROXY_DIR = os.path.join(tempfile.gettempdir(), "precisioncut_proxies")
os.makedirs(PROXY_DIR, exist_ok=True)

# ── Proxy task registry ───────────────────────────────────────────────────────
# task_id → { status, progress, proxy_path, error }
_proxy_tasks: dict = {}


class ProbeRequest(BaseModel):
    path: str


class ProxyRequest(BaseModel):
    path: str
    resolution: str = "1280x720"


# ── Probe ─────────────────────────────────────────────────────────────────────

@router.post("/probe")
async def probe_video(req: ProbeRequest):
    """Extract full metadata from a video file using ffprobe."""
    if not os.path.isfile(req.path):
        raise HTTPException(status_code=404, detail=f"File not found: {req.path}")
    try:
        metadata = extract_metadata(req.path)
        return {"success": True, "metadata": metadata}
    except Exception as e:
        logger.exception("Probe failed for %s", req.path)
        raise HTTPException(status_code=500, detail=str(e))


# ── Proxy ─────────────────────────────────────────────────────────────────────

def _proxy_hash(path: str) -> str:
    return hashlib.md5(path.encode()).hexdigest()[:12]


def _proxy_path_for(path: str) -> str:
    return os.path.join(PROXY_DIR, f"proxy_{_proxy_hash(path)}.mp4")


@router.post("/proxy")
async def start_proxy(req: ProxyRequest):
    """
    Start async proxy generation. Returns immediately with task_id.
    Use GET /video/proxy/{task_id}/progress for SSE updates.
    """
    if not os.path.isfile(req.path):
        raise HTTPException(status_code=404, detail=f"File not found: {req.path}")

    task_id = _proxy_hash(req.path)
    proxy_path = _proxy_path_for(req.path)

    # Already exists → return immediately
    if os.path.isfile(proxy_path):
        _proxy_tasks[task_id] = {"status": "completed", "progress": 100.0, "proxy_path": proxy_path, "error": None}
        return {"task_id": task_id, "cached": True, "proxy_path": proxy_path}

    # Already running
    if task_id in _proxy_tasks and _proxy_tasks[task_id]["status"] == "running":
        return {"task_id": task_id, "cached": False, "proxy_path": None}

    # Start background task (store reference to prevent GC)
    _proxy_tasks[task_id] = {"status": "running", "progress": 0.0, "proxy_path": proxy_path, "error": None}
    task = asyncio.create_task(_generate_proxy(task_id, req.path, proxy_path, req.resolution))
    _proxy_tasks[task_id]["_task"] = task  # keep reference alive

    return {"task_id": task_id, "cached": False, "proxy_path": None}


async def _generate_proxy(task_id: str, source: str, proxy_path: str, resolution: str):
    """Background task: run FFmpeg to generate the proxy, tracking progress."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        _proxy_tasks[task_id] = {**_proxy_tasks[task_id], "status": "failed", "error": "ffmpeg not found"}
        return

    # Get total duration for progress calculation
    total_duration = 0.0
    try:
        from ffmpeg.probe import extract_metadata
        meta = extract_metadata(source)
        total_duration = meta.get("duration", 0.0)
    except Exception:
        pass

    width, height = resolution.split("x")
    # Limit threads to avoid saturating the CPU — proxy is for preview only.
    max_threads = max(1, min(2, os.cpu_count() or 2))
    cmd = [
        ffmpeg_bin, "-y",
        "-threads", str(max_threads),
        "-i", source,
        "-vf", f"scale={width}:{height}:force_original_aspect_ratio=decrease",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28",
        "-c:a", "aac", "-b:a", "96k",
        "-threads", str(max_threads),
        "-movflags", "+faststart",
        "-progress", "pipe:2", "-nostats",
        proxy_path,
    ]

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )

    progress_buf: dict = {}

    async def read_stderr():
        assert proc.stderr is not None
        async for raw in proc.stderr:
            line = raw.decode("utf-8", errors="replace").strip()
            if "=" in line:
                k, _, v = line.partition("=")
                progress_buf[k.strip()] = v.strip()
                parsed = parse_progress_block(progress_buf)
                ct = parsed.get("current_time")
                if ct is not None and total_duration > 0:
                    pct = estimate_progress(ct, total_duration)
                    _proxy_tasks[task_id]["progress"] = pct

    try:
        await asyncio.gather(read_stderr())
        code = await proc.wait()
        if code == 0:
            _proxy_tasks[task_id].update({"status": "completed", "progress": 100.0})
            logger.info("Proxy completed: %s", proxy_path)
        else:
            _proxy_tasks[task_id].update({"status": "failed", "error": f"FFmpeg exit code {code}"})
    except Exception as exc:
        _proxy_tasks[task_id].update({"status": "failed", "error": str(exc)})
        logger.exception("Proxy task %s failed", task_id)


@router.get("/proxy/{task_id}/progress")
async def proxy_progress_sse(task_id: str):
    """SSE stream of proxy generation progress."""
    async def generate():
        while True:
            state = _proxy_tasks.get(task_id)
            if state is None:
                yield f"data: {json.dumps({'error': 'task not found'})}\n\n"
                return
            yield f"data: {json.dumps(state)}\n\n"
            if state["status"] in ("completed", "failed"):
                return
            await asyncio.sleep(0.5)

    return StreamingResponse(generate(), media_type="text/event-stream")


@router.get("/proxy/status")
async def proxy_status(path: str):
    """Check if a proxy exists for a given source path."""
    proxy_path = _proxy_path_for(path)
    task_id = _proxy_hash(path)
    exists = os.path.isfile(proxy_path)
    task = _proxy_tasks.get(task_id, {})
    return {
        "exists": exists,
        "proxy_path": proxy_path if exists else None,
        "task_id": task_id,
        "task_status": task.get("status"),
        "task_progress": task.get("progress", 0.0),
    }


# ── Waveform ──────────────────────────────────────────────────────────────────

WAVEFORM_DIR = os.path.join(tempfile.gettempdir(), "precisioncut_waveforms")
os.makedirs(WAVEFORM_DIR, exist_ok=True)


class WaveformRequest(BaseModel):
    path: str


@router.post("/waveform")
async def generate_waveform(req: WaveformRequest):
    """
    Generate a waveform PNG from the audio of the source file using FFmpeg showwavespic.
    Result is cached on disk keyed by file path hash.
    Returns waveform_path (local filesystem path) that the frontend loads via file:// URL.
    """
    if not os.path.isfile(req.path):
        raise HTTPException(status_code=404, detail=f"File not found: {req.path}")

    file_hash = hashlib.md5(req.path.encode()).hexdigest()[:12]
    waveform_path = os.path.join(WAVEFORM_DIR, f"waveform_{file_hash}.png")

    if os.path.isfile(waveform_path):
        return {"waveform_path": waveform_path, "cached": True, "has_audio": True}

    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise HTTPException(status_code=500, detail="ffmpeg not found")

    # showwavespic renders the full audio as a single image (4000×100 px, sqrt amplitude scale)
    cmd = [
        ffmpeg_bin, "-y",
        "-i", req.path,
        "-filter_complex",
        "[0:a]aformat=channel_layouts=mono,"
        "showwavespic=s=4000x100:colors=0x7c3aed:scale=sqrt[img]",
        "-map", "[img]",
        "-frames:v", "1",
        waveform_path,
    ]

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await proc.communicate()

        if proc.returncode != 0 or not os.path.isfile(waveform_path):
            err = stderr.decode("utf-8", errors="replace")
            # Gracefully handle files with no audio stream
            no_audio = any(phrase in err for phrase in (
                "does not contain",
                "matches no streams",
                "Invalid option",
                "Stream specifier",
            ))
            logger.debug("Waveform stderr: %s", err[:400])
            return {"waveform_path": None, "cached": False, "has_audio": not no_audio}

        return {"waveform_path": waveform_path, "cached": False, "has_audio": True}

    except Exception as exc:
        logger.exception("Waveform generation failed for %s", req.path)
        return {"waveform_path": None, "cached": False, "has_audio": False, "error": str(exc)}


# ── Thumbnails ────────────────────────────────────────────────────────────────

THUMB_DIR = os.path.join(tempfile.gettempdir(), "precisioncut_thumbs")
os.makedirs(THUMB_DIR, exist_ok=True)


@router.get("/thumbnail")
async def get_thumbnail(path: str, time: float, w: int = 160, h: int = 90):
    """
    Extract a single video frame at `time` seconds, scaled to w×h with black letterbox padding.
    Results are cached in the temp thumbnail directory and served as JPEG.
    """
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="File not found")

    file_hash = hashlib.md5(path.encode()).hexdigest()[:8]
    time_ms   = int(time * 1000)
    thumb_path = os.path.join(THUMB_DIR, f"thumb_{file_hash}_{time_ms}.jpg")

    if not os.path.isfile(thumb_path):
        ffmpeg_bin = shutil.which("ffmpeg")
        if not ffmpeg_bin:
            raise HTTPException(status_code=500, detail="ffmpeg not found")

        # Input-side seek (-ss before -i) for fast extraction; accurate enough for thumbnails
        cmd = [
            ffmpeg_bin, "-y",
            "-ss", str(time),
            "-i", path,
            "-vf", (
                f"scale={w}:{h}:force_original_aspect_ratio=decrease,"
                f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:black"
            ),
            "-vframes", "1",
            "-q:v", "5",
            thumb_path,
        ]

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        await proc.wait()

        if not os.path.isfile(thumb_path):
            raise HTTPException(status_code=500, detail="Thumbnail generation failed")

    return FileResponse(thumb_path, media_type="image/jpeg")
