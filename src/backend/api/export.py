"""Export API routes — start, monitor, cancel and preview export jobs."""

import logging
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from export.engine import build_export_command, build_encode_command, format_command_preview
from jobs.queue import job_queue

logger = logging.getLogger("precisioncut.export")
router = APIRouter()


class SegmentInput(BaseModel):
    id: str
    start: float
    end: float
    name: Optional[str] = None
    color: Optional[str] = None
    locked: Optional[bool] = None


class ExportConfig(BaseModel):
    source_video_path: str
    output_path: str
    format: str = "mp4"
    video_codec: str = "hevc"
    quality_profile: str = "balanced"
    gpu_encoder: Optional[str] = None
    audio_stream_count: Optional[int] = None
    segments: list[SegmentInput] = Field(min_length=1)


@router.post("/preview")
async def preview_export(config: ExportConfig):
    """Return the FFmpeg commands for both phases of this export config."""
    try:
        cmd_p1 = build_export_command(config.model_dump())
        # Build Phase 2 command preview (uses a placeholder intermediate path)
        cmd_p2 = build_encode_command(config.model_dump(), "<intermediate>.mp4")
        return {
            "command": format_command_preview(cmd_p1),
            "phase1_command": format_command_preview(cmd_p1),
            "phase2_command": format_command_preview(cmd_p2),
        }
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/start")
async def start_export(config: ExportConfig):
    """Queue a new export job and return its ID."""
    if not config.segments:
        raise HTTPException(status_code=400, detail="No segments provided")

    try:
        build_export_command(config.model_dump())
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    payload = config.model_dump()
    payload["segments"] = [s.model_dump() for s in config.segments]
    job = job_queue.add(payload)
    logger.info("Queued export job %s (%d segments)", job.id, len(config.segments))
    return {"job_id": job.id, "status": job.status}


@router.get("/{job_id}")
async def get_job(job_id: str):
    """Get current state of an export job."""
    job = job_queue.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return job.to_dict()


@router.get("/{job_id}/progress")
async def stream_progress(job_id: str):
    """SSE stream of job progress updates (polls every 500ms)."""
    import asyncio
    import json

    job = job_queue.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")

    async def generate():
        while True:
            j = job_queue.get(job_id)
            if j is None:
                break
            data = {
                "job_id": job_id,
                "status": j.status,
                "progress": j.progress,
                "speed": j.speed,
                "fps": j.fps,
                "eta": j.eta,
                "error": j.error,
            }
            yield f"data: {json.dumps(data)}\n\n"
            if j.status in ("completed", "failed", "cancelled"):
                break
            # gpu_fallback_pending: keep the SSE open so the frontend receives it
            await asyncio.sleep(0.5)

    return StreamingResponse(generate(), media_type="text/event-stream")


@router.post("/{job_id}/confirm-fallback")
async def confirm_fallback(job_id: str, confirmed: bool = True):
    """Resolve a gpu_fallback_pending job: continue with CPU (confirmed=true) or cancel."""
    job = job_queue.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status != "gpu_fallback_pending":
        raise HTTPException(status_code=400, detail="Job is not awaiting fallback confirmation")
    job.resolve_fallback(confirmed)
    return {"confirmed": confirmed}


@router.delete("/{job_id}")
async def cancel_job(job_id: str):
    """Cancel a running or pending export job."""
    ok = job_queue.cancel(job_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Job not found")
    return {"cancelled": True}


@router.get("/")
async def list_jobs():
    """List all jobs."""
    return {"jobs": job_queue.list_all()}


@router.post("/clear")
async def clear_completed():
    """Remove completed and failed jobs from the queue."""
    job_queue.clear_completed()
    return {"cleared": True}
