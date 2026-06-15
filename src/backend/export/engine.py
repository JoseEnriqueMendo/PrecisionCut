"""Export engine — builds FFmpeg commands and runs export jobs."""

from __future__ import annotations

import asyncio
import logging
import os
import shlex
import shutil
from typing import TYPE_CHECKING, Any, Optional

from export.filter_builder import build_filter_complex
from export.profiles import build_encoder_args, resolve_gpu_encoder
from ffmpeg.probe import probe_file
from ffmpeg.progress import parse_progress_block, estimate_progress, estimate_eta
from ffmpeg.gpu_detector import get_gpu_info

if TYPE_CHECKING:
    from jobs.queue import ExportJob

logger = logging.getLogger("precisioncut.export")


def count_audio_streams(source_path: str) -> int:
    """Return number of audio streams in the source file."""
    raw = probe_file(source_path)
    return sum(
        1 for s in raw.get("streams", [])
        if s.get("codec_type") == "audio"
    )


def build_export_command(config: dict[str, Any], gpu_info: Optional[dict] = None) -> list[str]:
    """
    Build the full FFmpeg command for a frame-perfect export.
    Always uses filter_complex trim/atrim + concat — never -c copy.
    """
    segments = config.get("segments", [])
    source_path = config.get("source_video_path", "")
    output_path = config.get("output_path", "output.mp4")
    video_codec = config.get("video_codec", "hevc")
    quality_profile = config.get("quality_profile", "balanced")
    output_format = config.get("format", "mp4")

    if not segments:
        raise ValueError("No segments provided")
    if not source_path:
        raise ValueError("source_video_path is required")
    if not os.path.isfile(source_path):
        raise FileNotFoundError(f"Source video not found: {source_path}")

    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg not found in PATH")

    audio_stream_count = config.get("audio_stream_count")
    if audio_stream_count is None:
        audio_stream_count = count_audio_streams(source_path)

    if gpu_info is None:
        gpu_info = get_gpu_info()

    filter_complex, map_args = build_filter_complex(segments, audio_stream_count)
    gpu_encoder = resolve_gpu_encoder(
        video_codec,
        gpu_info,
        config.get("gpu_encoder"),
    )
    encoder_args = build_encoder_args(
        video_codec=video_codec,
        quality_profile=quality_profile,
        gpu_encoder=gpu_encoder,
        has_audio=audio_stream_count > 0,
    )

    cmd = [
        ffmpeg_bin, "-y",
        "-i", source_path,
        "-filter_complex", filter_complex,
        *map_args,
        *encoder_args,
    ]

    if output_format in ("mp4", "mov"):
        cmd.extend(["-movflags", "+faststart"])

    cmd.extend([
        "-progress", "pipe:2",
        "-nostats",
        output_path,
    ])

    return cmd


def format_command_preview(cmd: list[str]) -> str:
    """Format command list as a shell-safe string for UI preview."""
    return " ".join(shlex.quote(part) for part in cmd)


async def run_export(job: "ExportJob"):
    """Execute the FFmpeg export for a job, updating progress in-place."""
    config = job.config
    segments = config.get("segments", [])
    total_duration = sum(s["end"] - s["start"] for s in segments)

    cmd = build_export_command(config)

    logger.info("Starting export job %s", job.id)
    logger.debug("FFmpeg cmd: %s", format_command_preview(cmd))

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )

    progress_buf: dict[str, str] = {}

    async def read_stderr():
        assert proc.stderr is not None
        async for raw_line in proc.stderr:
            line = raw_line.decode("utf-8", errors="replace").strip()
            if "=" in line:
                key, _, val = line.partition("=")
                progress_buf[key.strip()] = val.strip()
                parsed = parse_progress_block(progress_buf)
                ct = parsed.get("current_time")
                if ct is not None:
                    job.progress = estimate_progress(ct, total_duration)
                    job.speed = parsed.get("speed")
                    job.fps = parsed.get("fps")
                    job.eta = estimate_eta(ct, total_duration, job.speed)
            if job.status == "cancelled":
                proc.kill()
                return

    await asyncio.gather(read_stderr())
    return_code = await proc.wait()

    if return_code != 0 and job.status != "cancelled":
        raise RuntimeError(f"FFmpeg exited with code {return_code}")
