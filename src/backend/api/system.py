"""System monitoring API — CPU, RAM, GPU stats."""

import asyncio
import logging
from typing import Optional

import psutil
from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from ffmpeg.gpu_detector import get_gpu_info

logger = logging.getLogger("precisioncut.system")
router = APIRouter()


@router.get("/gpu")
async def get_gpu():
    """Detect and return GPU info with supported encoders."""
    return {"gpu": get_gpu_info()}


@router.get("/stats")
async def get_stats():
    """Return current CPU, RAM usage."""
    mem = psutil.virtual_memory()
    return {
        # interval=None: non-blocking (delta since last call). interval=0.1 froze the event loop on every poll.
        "cpu_percent": psutil.cpu_percent(interval=None),
        "ram_used": mem.used,
        "ram_total": mem.total,
        "ram_percent": mem.percent,
    }


@router.get("/stats/stream")
async def stream_stats():
    """SSE stream of system stats every 2 seconds."""
    import json

    async def generate():
        while True:
            mem = psutil.virtual_memory()
            data = {
                "cpu_percent": psutil.cpu_percent(interval=None),
                "ram_used": mem.used,
                "ram_total": mem.total,
            }
            yield f"data: {json.dumps(data)}\n\n"
            await asyncio.sleep(2)

    return StreamingResponse(generate(), media_type="text/event-stream")
