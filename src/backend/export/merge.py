"""Video Merge service — builds concat command and runs merge jobs."""

from __future__ import annotations

import asyncio
import logging
import os
import shutil
import tempfile
from typing import TYPE_CHECKING

from ffmpeg.gpu_detector import get_gpu_info
from ffmpeg.progress import estimate_eta, estimate_progress, parse_progress_block

from export.profiles import build_concat_safe_params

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

    for f in files:
        path = f.get("path")
        if not os.path.isfile(path):
            raise FileNotFoundError(f"Source video file not found: {path}")

    logger.info(
        "Starting merge job %s (mode=%s, duration=%.2fs)", job.id, mode, total_duration
    )

    # Detect GPU encoder once for this job
    gpu_info = get_gpu_info()
    gpu_hevc = (
        gpu_info.get("encoder_hevc")
        if gpu_info and gpu_info.get("type") != "software"
        else None
    )
    gpu_h264 = (
        gpu_info.get("encoder_h264")
        if gpu_info and gpu_info.get("type") != "software"
        else None
    )
    gpu_encoder = gpu_hevc or gpu_h264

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
                elif line:
                    lower = line.lower()
                    if any(kw in lower for kw in ("error", "failed", "invalid", "unable", "cannot", "no such")):
                        logger.warning("FFmpeg [merge %s]: %s", job.id, line)
                    else:
                        logger.debug("FFmpeg [merge %s]: %s", job.id, line)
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

    n = len(files)
    file_paths = [f.get("path") for f in files]
    concat_path: str | None = None

    try:
        if mode == "fast":
            # Stream copy — no re-encoding, no decoding. Safe when files are fully
            # compatible. The concat demuxer is fine here because -c copy never
            # decodes HEVC, so there are no decoder-state issues at boundaries.
            concat_lines = ["ffconcat version 1.0"]
            for path in file_paths:
                formatted = path.replace("\\", "/").replace("'", "\\'")
                concat_lines.append(f"file '{formatted}'")

            temp_dir = tempfile.gettempdir()
            concat_path = os.path.join(temp_dir, f"concat_{job.id}.txt")
            with open(concat_path, "w", encoding="utf-8") as fh:
                fh.write("\n".join(concat_lines) + "\n")

            cmd = [
                ffmpeg_bin, "-y",
                "-f", "concat", "-safe", "0",
                "-i", concat_path,
                "-c", "copy",
                "-progress", "pipe:2", "-nostats",
                output_path,
            ]
            rc = await run_cmd(cmd)
            if rc != 0 and job.status != "cancelled":
                raise RuntimeError(
                    f"Fast merge (stream copy) failed with exit code {rc}"
                )

        else:
            # safe and force modes: use individual -i inputs + filter_complex concat.
            #
            # Why NOT -f concat for re-encode:
            # The concat demuxer feeds all files through a single shared HEVC decoder.
            # When it switches to a new independently-encoded file the decoder inherits
            # stale SPS/PPS and reference-picture state from the previous file, causing
            # cascading "No ref lists in SPS" / "Skipping invalid undecodable NALU"
            # errors that corrupt frames at every file boundary. Using separate -i
            # inputs gives each file its own decoder instance — no shared state.

            target_w = config.get("target_width") if mode == "force" else None
            target_h = config.get("target_height") if mode == "force" else None
            target_fps = config.get("target_fps") if mode == "force" else None

            # Per-input video filter chain
            vf_prefix = ""
            if target_w and target_h:
                vf_prefix += f"scale={target_w}:{target_h}:flags=lanczos,"
            if target_fps:
                vf_prefix += f"fps={target_fps},"
            per_video = f"{vf_prefix}format=yuv420p"

            # Per-input audio: normalize to 48 kHz stereo before concat
            per_audio = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"

            # Build filter_complex:
            # [0:v]<vf>[v0];[0:a]<af>[a0];...;[v0][a0][v1][a1]...concat=n=N:v=1:a=1[vout][aout]
            filter_parts = []
            for i in range(n):
                filter_parts.append(f"[{i}:v]{per_video}[v{i}]")
                filter_parts.append(f"[{i}:a]{per_audio}[a{i}]")
            concat_in = "".join(f"[v{i}][a{i}]" for i in range(n))
            filter_parts.append(f"{concat_in}concat=n={n}:v=1:a=1[vout][aout]")
            filter_complex = ";".join(filter_parts)

            input_args: list[str] = []
            for path in file_paths:
                input_args.extend(["-i", path])

            base_args = [
                ffmpeg_bin, "-y",
                *input_args,
                "-filter_complex", filter_complex,
                "-map", "[vout]",
                "-map", "[aout]",
                "-c:a", "aac", "-b:a", "320k",
                "-progress", "pipe:2", "-nostats",
            ]

            enc_type = "hevc" if gpu_encoder and "hevc" in gpu_encoder else "h264"

            rc = 1  # start at failure so CPU runs if there is no GPU encoder
            if gpu_encoder:
                gpu_cmd = base_args + [
                    "-c:v", gpu_encoder,
                    "-rc", "vbr",
                    "-preset", "p7",
                    "-cq", "18",
                    *build_concat_safe_params(enc_type, gpu_encoder),
                    output_path,
                ]
                logger.debug(
                    "Merge GPU (%s): %s", gpu_encoder, " ".join(gpu_cmd)
                )
                rc = await run_cmd(gpu_cmd)
                if rc != 0 and job.status != "cancelled":
                    logger.warning(
                        "Merge GPU (%s) failed (code %d), falling back to CPU",
                        gpu_encoder, rc,
                    )
                    reset_stats()

            if rc != 0 and job.status != "cancelled":
                cpu_cmd = base_args + [
                    "-c:v", "libx265", "-crf", "18", "-preset", "medium",
                    *build_concat_safe_params("hevc", None),
                    output_path,
                ]
                rc = await run_cmd(cpu_cmd)
                if rc != 0 and job.status != "cancelled":
                    raise RuntimeError(
                        f"{mode.capitalize()} merge CPU fallback failed with exit code {rc}"
                    )

    finally:
        if concat_path and os.path.exists(concat_path):
            try:
                os.remove(concat_path)
            except Exception as e:
                logger.warning("Failed to delete concat file %s: %s", concat_path, e)
