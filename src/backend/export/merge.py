"""Video Merge service — builds concat command and runs merge jobs."""

from __future__ import annotations

import asyncio
import logging
import os
import shutil
import tempfile
from typing import TYPE_CHECKING, Any

from ffmpeg.progress import estimate_eta, estimate_progress, parse_progress_block

if TYPE_CHECKING:
    from jobs.queue import ExportJob

logger = logging.getLogger("precisioncut.merge")


async def run_merge(job: ExportJob):
    """Execute video merge with mode support: fast / safe / force."""
    config = job.config
    files = config.get("files", [])
    output_path = config.get("output_path")
    mode = config.get("mode", "safe")  # "fast" | "safe" | "force"

    if not files:
        raise ValueError("No files provided for merging")
    if not output_path:
        raise ValueError("output_path is required")
    if len(files) < 2:
        raise ValueError("At least 2 files are required for merging")

    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg not found in PATH")

    total_duration = sum(float(f.get("duration", 0) or 0) for f in files)
    if total_duration <= 0:
        total_duration = 1.0

    # Build concat list file
    concat_lines = []
    for f in files:
        path = f.get("path")
        if not os.path.isfile(path):
            raise FileNotFoundError(f"Source video file not found: {path}")
        formatted = path.replace("\\", "/").replace("'", "\\'")
        concat_lines.append(f"file '{formatted}'")

    temp_dir = tempfile.gettempdir()
    concat_path = os.path.join(temp_dir, f"concat_{job.id}.txt")
    with open(concat_path, "w", encoding="utf-8") as f:
        f.write("\n".join(concat_lines) + "\n")

    logger.info(
        "Starting merge job %s (mode=%s, duration=%.2fs)", job.id, mode, total_duration
    )

    # Progress reader — shared across all commands
    async def run_cmd(cmd: list) -> int:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        buf: dict = {}

        async def drain():
            assert proc.stderr is not None
            async for raw in proc.stderr:
                line = raw.decode("utf-8", errors="replace").strip()
                if "=" in line:
                    k, _, v = line.partition("=")
                    buf[k.strip()] = v.strip()
                    parsed = parse_progress_block(buf)
                    ct = parsed.get("current_time")
                    if ct is not None:
                        job.progress = estimate_progress(ct, total_duration)
                        job.speed = parsed.get("speed")
                        job.fps = parsed.get("fps")
                        job.eta = estimate_eta(ct, total_duration, job.speed)
                if job.status == "cancelled":
                    proc.kill()
                    return

        await asyncio.gather(drain())
        return await proc.wait()

    def reset_stats():
        job.progress = 0.0
        job.speed = None
        job.fps = None
        job.eta = None

    try:
        if mode == "fast":
            # Stream copy — no re-encoding. Only safe when files are fully compatible.
            cmd = [
                ffmpeg_bin,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                concat_path,
                "-c",
                "copy",
                "-progress",
                "pipe:2",
                "-nostats",
                output_path,
            ]
            rc = await run_cmd(cmd)
            if rc != 0 and job.status != "cancelled":
                raise RuntimeError(
                    f"Fast merge (stream copy) failed with exit code {rc}"
                )

        elif mode == "force":
            # Force merge: full re-encode with normalization filters to fix incompatibilities.
            target_w = config.get("target_width")
            target_h = config.get("target_height")
            target_fps = config.get("target_fps")

            vf_parts = []
            if target_w and target_h:
                vf_parts.append(f"scale={target_w}:{target_h}:flags=lanczos")
            if target_fps:
                vf_parts.append(f"fps={target_fps}")
            vf_parts.append("format=yuv420p")
            vf = ",".join(vf_parts)

            base_args = [
                ffmpeg_bin,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                concat_path,
                "-vf",
                vf,
                "-c:a",
                "aac",
                "-b:a",
                "320k",
                "-ar",
                "48000",
                "-ac",
                "2",
                "-progress",
                "pipe:2",
                "-nostats",
            ]

            # Try GPU first
            gpu_cmd = base_args + [
                "-c:v",
                "hevc_nvenc",
                "-preset",
                "p7",
                "-cq",
                "18",
                output_path,
            ]
            rc = await run_cmd(gpu_cmd)
            if rc != 0 and job.status != "cancelled":
                logger.warning("Force-merge GPU failed, falling back to CPU")
                reset_stats()
                cpu_cmd = base_args + [
                    "-c:v",
                    "libx265",
                    "-crf",
                    "18",
                    "-preset",
                    "slow",
                    output_path,
                ]
                rc = await run_cmd(cpu_cmd)
                if rc != 0 and job.status != "cancelled":
                    raise RuntimeError(
                        f"Force merge CPU fallback failed with exit code {rc}"
                    )

        else:  # safe (default) — re-encode, GPU with CPU fallback
            base_args = [
                ffmpeg_bin,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                concat_path,
                "-c:a",
                "aac",
                "-b:a",
                "320k",
                "-progress",
                "pipe:2",
                "-nostats",
            ]
            gpu_cmd = base_args + [
                "-c:v",
                "hevc_nvenc",
                "-preset",
                "p7",
                "-cq",
                "18",
                output_path,
            ]
            rc = await run_cmd(gpu_cmd)
            if rc != 0 and job.status != "cancelled":
                logger.warning("Safe-merge GPU failed, falling back to CPU")
                reset_stats()
                cpu_cmd = base_args + [
                    "-c:v",
                    "libx265",
                    "-crf",
                    "18",
                    "-preset",
                    "slow",
                    output_path,
                ]
                rc = await run_cmd(cpu_cmd)
                if rc != 0 and job.status != "cancelled":
                    raise RuntimeError(
                        f"Safe merge CPU fallback failed with exit code {rc}"
                    )

    finally:
        if os.path.exists(concat_path):
            try:
                os.remove(concat_path)
            except Exception as e:
                logger.warning("Failed to delete concat file %s: %s", concat_path, e)
