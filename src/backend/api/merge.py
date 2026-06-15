"""Merge API routes — validation, filename generation, and starting merge jobs."""

import asyncio
import logging
import os
import re
import shutil
from typing import List, Optional

from fastapi import APIRouter, HTTPException
from jobs.queue import job_queue
from pydantic import BaseModel, Field

logger = logging.getLogger("precisioncut.merge")
router = APIRouter()


class MergeFile(BaseModel):
    path: str
    duration: float
    size: int


class MergeValidateRequest(BaseModel):
    files: List[MergeFile] = Field(min_length=2)
    output_path: str


class AnalyzeRequest(BaseModel):
    paths: List[str]


class MergeStartRequest(BaseModel):
    files: List[MergeFile] = Field(min_length=2)
    output_path: str
    mode: str = "safe"
    target_width: Optional[int] = None
    target_height: Optional[int] = None
    target_fps: Optional[float] = None


class GenerateNameRequest(BaseModel):
    paths: List[str]


@router.post("/validate")
async def validate_merge(req: MergeValidateRequest):
    """Validate that files exist and that the output folder has enough disk space."""
    # 1. Check file existence
    for f in req.files:
        if not os.path.isfile(f.path):
            raise HTTPException(status_code=400, detail=f"File not found: {f.path}")

    # 2. Check output directory
    output_dir = os.path.dirname(req.output_path)
    if not output_dir:
        output_dir = os.getcwd()

    if not os.path.exists(output_dir):
        raise HTTPException(
            status_code=400, detail=f"Output directory does not exist: {output_dir}"
        )

    if not os.access(output_dir, os.W_OK):
        raise HTTPException(
            status_code=400,
            detail=f"No write permission for output directory: {output_dir}",
        )

    # 3. Check disk space (Total sizes * 1.2 safety factor)
    total_size = sum(f.size for f in req.files)
    required_space = total_size * 1.2

    try:
        usage = shutil.disk_usage(output_dir)
        if usage.free < required_space:
            req_gb = required_space / (1024**3)
            free_gb = usage.free / (1024**3)
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient disk space in output directory. Required: {req_gb:.2f} GB, Free: {free_gb:.2f} GB",
            )
    except Exception as exc:
        if isinstance(exc, HTTPException):
            raise exc
        logger.warning("Failed to check disk usage: %s", exc)

    return {"success": True}


@router.post("/generate-name")
async def generate_name(req: GenerateNameRequest):
    """Generate a merged filename suggested prefix.

    1. Matches regex on first file (numbered episode style): ^(.*?)\\s*-\\s*\\d{1,4}$
    2. Fallback to common prefix.
    """
    paths = req.paths
    if not paths:
        return {"name": "Merged - FULL"}

    # 1. Try matching first file name
    first_basename = os.path.splitext(os.path.basename(paths[0]))[0]
    match = re.match(r"^(.*?)\s*-\s*\d{1,4}$", first_basename)
    if match:
        prefix = match.group(1).strip()
        if prefix:
            return {"name": f"{prefix} - FULL"}

    # 2. Try common prefix fallback
    names = [os.path.splitext(os.path.basename(p))[0] for p in paths]
    common = os.path.commonprefix(names)
    # Clean trailing hyphens, underscores, or whitespace
    common = re.sub(r"[\s\-_]+$", "", common)
    if len(common) >= 2:
        return {"name": f"{common} - FULL"}

    return {"name": "Merged - FULL"}


@router.post("/analyze")
async def analyze_compatibility(req: AnalyzeRequest):
    """Deep-probe all files and return a pre-merge compatibility report."""
    from analysis.merge_compat import analyze_file, check_compatibility, report_to_dict

    analyses = await asyncio.gather(*[analyze_file(p) for p in req.paths])
    report = check_compatibility(list(analyses))
    return report_to_dict(report)


@router.post("/start")
async def start_merge(req: MergeStartRequest):
    """Queue a new merge job and return its ID."""
    # Re-validate locally to be safe
    for f in req.files:
        if not os.path.isfile(f.path):
            raise HTTPException(status_code=400, detail=f"File not found: {f.path}")

    payload = req.model_dump()
    payload["job_type"] = "merge"
    payload["mode"] = req.mode
    payload["target_width"] = req.target_width
    payload["target_height"] = req.target_height
    payload["target_fps"] = req.target_fps

    job = job_queue.add(payload)
    logger.info("Queued merge job %s with %d files", job.id, len(req.files))
    return {"job_id": job.id, "status": job.status}
