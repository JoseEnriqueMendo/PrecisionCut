"""Jobs API — alias routes for job queue (thin layer over export.py queue)."""

from fastapi import APIRouter
from jobs.queue import job_queue

router = APIRouter()


@router.get("/")
async def list_all_jobs():
    return {"jobs": job_queue.list_all()}


@router.get("/stats")
async def queue_stats():
    jobs = job_queue.list_all()
    counts = {}
    for j in jobs:
        counts[j["status"]] = counts.get(j["status"], 0) + 1
    return {"total": len(jobs), "by_status": counts}
