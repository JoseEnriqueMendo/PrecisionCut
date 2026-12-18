"""Video API routes — probe, proxy generation (async+SSE), waveform, thumbnails."""

import asyncio
import hashlib
import json
import logging
import mimetypes
import os
import shutil
import tempfile
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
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


# ── Snapshot ──────────────────────────────────────────────────────────────────

class SnapshotRequest(BaseModel):
    path: str
    time: float
    output_path: str


@router.post("/snapshot")
async def snapshot(req: SnapshotRequest):
    """Save one full-resolution frame of the original video (not the proxy) as PNG/JPG."""
    if not os.path.isfile(req.path):
        raise HTTPException(status_code=404, detail=f"File not found: {req.path}")
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise HTTPException(status_code=500, detail="ffmpeg not found in PATH")

    os.makedirs(os.path.dirname(os.path.abspath(req.output_path)), exist_ok=True)

    # -ss before -i is frame-accurate in modern ffmpeg (decodes up to the exact frame)
    cmd = [ffmpeg_bin, "-y", "-v", "error", "-ss", f"{max(0.0, req.time):.6f}", "-i", req.path, "-frames:v", "1"]
    if req.output_path.lower().endswith((".jpg", ".jpeg")):
        cmd += ["-q:v", "2"]
    cmd.append(req.output_path)

    proc = await asyncio.create_subprocess_exec(*cmd, stderr=asyncio.subprocess.PIPE)
    _, stderr = await proc.communicate()
    if proc.returncode != 0 or not os.path.isfile(req.output_path):
        err = stderr.decode(errors="replace").strip() or "ffmpeg failed"
        logger.error("Snapshot failed: %s", err)
        raise HTTPException(status_code=500, detail=err)
    return {"success": True, "output_path": req.output_path}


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
    logger.info("[proxy] Request for: %s", req.path)
    if not os.path.isfile(req.path):
        logger.error("[proxy] File not found: %s", req.path)
        raise HTTPException(status_code=404, detail=f"File not found: {req.path}")

    task_id = _proxy_hash(req.path)
    proxy_path = _proxy_path_for(req.path)
    logger.info("[proxy] task_id=%s  proxy_path=%s", task_id, proxy_path)

    # Already exists → return immediately
    if os.path.isfile(proxy_path):
        logger.info("[proxy] Cache hit — returning existing proxy")
        _proxy_tasks[task_id] = {"status": "completed", "progress": 100.0, "proxy_path": proxy_path, "error": None}
        return {"task_id": task_id, "cached": True, "proxy_path": proxy_path}

    # Already running
    if task_id in _proxy_tasks and _proxy_tasks[task_id]["status"] == "running":
        logger.info("[proxy] Already running, returning task_id")
        return {"task_id": task_id, "cached": False, "proxy_path": None}

    # Start background task (store reference to prevent GC)
    logger.info("[proxy] Starting new proxy task")
    _proxy_tasks[task_id] = {"status": "running", "progress": 0.0, "proxy_path": proxy_path, "error": None}
    task = asyncio.create_task(_generate_proxy(task_id, req.path, proxy_path, req.resolution))
    _proxy_tasks[task_id]["_task"] = task  # keep reference alive

    return {"task_id": task_id, "cached": False, "proxy_path": None}


async def _generate_proxy(task_id: str, source: str, proxy_path: str, resolution: str):
    """Background task: run FFmpeg to generate the proxy, tracking progress."""
    logger.info("[proxy:%s] Starting generation", task_id)
    logger.info("[proxy:%s] Source: %s", task_id, source)
    logger.info("[proxy:%s] Output: %s", task_id, proxy_path)

    ffmpeg_bin = shutil.which("ffmpeg")
    logger.info("[proxy:%s] ffmpeg binary: %s", task_id, ffmpeg_bin or "NOT FOUND")
    if not ffmpeg_bin:
        err = "ffmpeg not found in PATH"
        _proxy_tasks[task_id].update({"status": "failed", "error": err})
        logger.error("[proxy:%s] %s", task_id, err)
        return

    total_duration = 0.0
    try:
        from ffmpeg.probe import extract_metadata
        meta = extract_metadata(source)
        total_duration = meta.get("duration", 0.0)
        logger.info("[proxy:%s] Duration: %.2fs", task_id, total_duration)
    except Exception as exc:
        logger.warning("[proxy:%s] Could not probe duration: %s", task_id, exc)

    width, height = resolution.split("x")
    enc_threads = str(os.cpu_count() or 4)
    cmd = [
        ffmpeg_bin, "-y",
        "-i", source,
        # format=yuv420p in the filter chain ensures 8-bit 4:2:0 before the encoder sees it
        "-vf", f"scale={width}:{height}:force_original_aspect_ratio=decrease,format=yuv420p",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28",
        "-profile:v", "main", "-level", "4.0",
        # Force SDR BT.709 color-space metadata. HDR sources (BT.2020/PQ) carry that
        # metadata into the H.264 stream and Chromium rejects it ("Unsupported pixel
        # format: -1"), silently preventing playback.
        "-colorspace", "bt709",
        "-color_primaries", "bt709",
        "-color_trc", "bt709",
        "-color_range", "tv",
        "-c:a", "aac", "-b:a", "96k",
        "-threads", enc_threads,
        "-movflags", "+faststart",
        "-progress", "pipe:2", "-nostats",
        proxy_path,
    ]
    logger.info("[proxy:%s] CMD: %s", task_id, " ".join(cmd))

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
    except Exception as exc:
        err = f"Failed to spawn FFmpeg: {exc}"
        _proxy_tasks[task_id].update({"status": "failed", "error": err})
        logger.error("[proxy:%s] %s", task_id, err)
        return

    logger.info("[proxy:%s] FFmpeg PID: %s", task_id, proc.pid)
    progress_buf: dict = {}
    last_log_pct = -1.0

    async def read_stderr():
        nonlocal last_log_pct
        assert proc.stderr is not None
        async for raw in proc.stderr:
            line = raw.decode("utf-8", errors="replace").strip()
            logger.debug("[proxy:%s] stderr: %s", task_id, line)
            if "=" in line:
                k, _, v = line.partition("=")
                progress_buf[k.strip()] = v.strip()
                parsed = parse_progress_block(progress_buf)
                ct = parsed.get("current_time")
                if ct is not None and total_duration > 0:
                    pct = estimate_progress(ct, total_duration)
                    _proxy_tasks[task_id]["progress"] = pct
                    if pct - last_log_pct >= 5.0:
                        logger.info("[proxy:%s] Progress: %.1f%%", task_id, pct)
                        last_log_pct = pct

    try:
        await asyncio.gather(read_stderr())
        code = await proc.wait()
        logger.info("[proxy:%s] FFmpeg exit code: %d", task_id, code)
        if code == 0:
            _proxy_tasks[task_id].update({"status": "completed", "progress": 100.0})
            logger.info("[proxy:%s] Proxy completed: %s", task_id, proxy_path)
        else:
            err = f"FFmpeg exit code {code}"
            _proxy_tasks[task_id].update({"status": "failed", "error": err})
            logger.error("[proxy:%s] %s", task_id, err)
    except Exception as exc:
        _proxy_tasks[task_id].update({"status": "failed", "error": str(exc)})
        logger.exception("[proxy:%s] Unexpected error", task_id)


@router.get("/proxy/{task_id}/progress")
async def proxy_progress_sse(task_id: str):
    """SSE stream of proxy generation progress."""
    async def generate():
        while True:
            state = _proxy_tasks.get(task_id)
            if state is None:
                yield f"data: {json.dumps({'error': 'task not found'})}\n\n"
                return
            # Exclude internal keys (asyncio.Task) that are not JSON-serializable
            safe = {k: v for k, v in state.items() if k != "_task"}
            yield f"data: {json.dumps(safe)}\n\n"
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


# ── Stream ────────────────────────────────────────────────────────────────────

@router.get("/stream")
async def stream_video(path: str, request: Request):
    """Stream a local video file via HTTP with Range support for in-browser seeking."""
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail=f"File not found: {path}")

    file_size = os.path.getsize(path)
    content_type, _ = mimetypes.guess_type(path)
    if not content_type or not content_type.startswith("video/"):
        content_type = "video/mp4"

    range_header = request.headers.get("range")

    if range_header:
        try:
            raw = range_header.strip().replace("bytes=", "")
            parts = raw.split("-")
            start = int(parts[0]) if parts[0] else 0
            end = int(parts[1]) if len(parts) > 1 and parts[1] else file_size - 1
        except (ValueError, IndexError):
            raise HTTPException(status_code=416, detail="Invalid Range header")

        if start >= file_size or start > end:
            raise HTTPException(
                status_code=416,
                detail="Range not satisfiable",
                headers={"Content-Range": f"bytes */{file_size}"},
            )

        end = min(end, file_size - 1)
        content_length = end - start + 1

        def _iter_range():
            with open(path, "rb") as f:
                f.seek(start)
                remaining = content_length
                while remaining > 0:
                    data = f.read(min(65536, remaining))
                    if not data:
                        break
                    remaining -= len(data)
                    yield data

        return StreamingResponse(
            _iter_range(),
            status_code=206,
            media_type=content_type,
            headers={
                "Content-Range": f"bytes {start}-{end}/{file_size}",
                "Accept-Ranges": "bytes",
                "Content-Length": str(content_length),
            },
        )

    def _iter_full():
        with open(path, "rb") as f:
            while True:
                data = f.read(65536)
                if not data:
                    break
                yield data

    return StreamingResponse(
        _iter_full(),
        status_code=200,
        media_type=content_type,
        headers={
            "Accept-Ranges": "bytes",
            "Content-Length": str(file_size),
        },
    )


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


# ── Waveform image serve ──────────────────────────────────────────────────────

@router.get("/waveform/image")
async def serve_waveform_image(path: str):
    """Serve a pre-generated waveform PNG via HTTP (avoids file:// cross-origin issues)."""
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Waveform not found")
    return FileResponse(path, media_type="image/png")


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
