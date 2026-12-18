"""In-memory export job queue.

Jobs are keyed by UUID. A single asyncio background worker processes
one job at a time. The queue is reset on backend restart (no persistence yet).
"""

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from typing import Dict, Optional

logger = logging.getLogger("precisioncut.jobs")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class ExportJob:
    def __init__(self, config: dict):
        self.id = str(uuid.uuid4())
        self.status = "pending"  # pending|running|gpu_fallback_pending|completed|failed|cancelled
        self.config = config
        self.progress: float = 0.0
        self.speed: Optional[float] = None
        self.fps: Optional[float] = None
        self.eta: Optional[float] = None
        self.error: Optional[str] = None
        self.created = _now()
        self.started: Optional[str] = None
        self.finished: Optional[str] = None
        # Used to pause the engine and wait for the user to confirm CPU fallback.
        self._fallback_event: asyncio.Event = asyncio.Event()
        self.fallback_confirmed: Optional[bool] = None

    def resolve_fallback(self, confirmed: bool) -> None:
        """Called by the API endpoint when the user responds to the fallback modal."""
        self.fallback_confirmed = confirmed
        self._fallback_event.set()

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "status": self.status,
            "config": self.config,
            "progress": self.progress,
            "speed": self.speed,
            "fps": self.fps,
            "eta": self.eta,
            "error": self.error,
            "created": self.created,
            "started": self.started,
            "finished": self.finished,
        }


class JobQueue:
    def __init__(self):
        self._jobs: Dict[str, ExportJob] = {}
        # Do NOT create asyncio.Queue here — module is imported before uvicorn's
        # event loop starts. In Python 3.9, Queue binds to get_event_loop() at
        # construction; at import time that is the default (selector) loop, not
        # uvicorn's ProactorEventLoop on Windows, causing "Future attached to a
        # different loop" errors on every idle wait. Created lazily instead.
        self._queue: Optional[asyncio.Queue] = None
        self._worker_task: Optional[asyncio.Task] = None

    def _ensure_queue(self) -> asyncio.Queue:
        if self._queue is None:
            self._queue = asyncio.Queue()
        return self._queue

    def start_worker(self):
        if self._worker_task is None or self._worker_task.done():
            self._worker_task = asyncio.create_task(self._worker())

    async def _worker(self):
        q = self._ensure_queue()
        while True:
            job_id = await q.get()
            job = self._jobs.get(job_id)
            if job is None or job.status == "cancelled":
                q.task_done()
                continue
            await self._run_job(job)
            q.task_done()

    async def _run_job(self, job: ExportJob):
        job.status = "running"
        job.started = _now()
        try:
            if job.config.get("job_type") == "merge":
                from export.merge import run_merge
                await run_merge(job)
            else:
                from export.engine import run_export
                await run_export(job)

            if job.status != "cancelled":
                job.status = "completed"
                job.progress = 100.0
        except Exception as exc:
            logger.error("Job %s failed: %s", job.id, exc)
            job.status = "failed"
            job.error = str(exc)
        finally:
            job.finished = _now()

    def add(self, config: dict) -> ExportJob:
        job = ExportJob(config)
        self._jobs[job.id] = job
        self._ensure_queue().put_nowait(job.id)
        self.start_worker()
        return job

    def get(self, job_id: str) -> Optional[ExportJob]:
        return self._jobs.get(job_id)

    def list_all(self) -> list:
        return [j.to_dict() for j in self._jobs.values()]

    def cancel(self, job_id: str) -> bool:
        job = self._jobs.get(job_id)
        if job is None:
            return False
        job.status = "cancelled"
        return True

    def clear_completed(self):
        to_remove = [jid for jid, j in self._jobs.items() if j.status in ("completed", "failed")]
        for jid in to_remove:
            del self._jobs[jid]


# Singleton — imported by api/jobs.py and export/engine.py
job_queue = JobQueue()
