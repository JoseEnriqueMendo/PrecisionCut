"""Export engine — two-phase pipeline for frame-accurate, concat-safe export.

Architecture
------------
Phase 1 — CUT
    ``filter_complex`` trim/atrim + concat  →  H.264 intra-friendly temp file
    * GPU H.264 encoder (h264_nvenc / h264_amf / h264_qsv) when available
    * libx264 fallback if GPU fails or is unavailable
    * -bf 0  -g 30  yuv420p  pcm_s16le (lossless audio)
    * HEVC is NEVER used here: eliminates RPS / NALU / zero-refs errors

Phase 2 — ENCODE
    Clean H.264 intermediate  →  user-selected final codec (HEVC, H.264, AV1)
    * GPU (NVENC / AMF / QSV) when available, CPU fallback
    * Concat-safe GOP params applied (−bf 0, −g 60, −scenecut 0)

The two phases are invisible to the user: progress flows 0 → 50 % (Phase 1)
then 50 → 100 % (Phase 2); job status and UI are unchanged.
"""

from __future__ import annotations

import asyncio
import logging
import os
import shlex
import shutil
import tempfile
from typing import TYPE_CHECKING, Any, Optional

from ffmpeg.gpu_detector import get_gpu_info, invalidate_gpu_encoder
from ffmpeg.probe import probe_file
from ffmpeg.progress import estimate_eta, estimate_progress, parse_progress_block

from export.filter_builder import build_filter_complex
from export.profiles import (
    build_encoder_args,
    build_intermediate_args,
    resolve_gpu_encoder,
)

if TYPE_CHECKING:
    from jobs.queue import ExportJob

logger = logging.getLogger("precisioncut.export")


# ── Helpers ───────────────────────────────────────────────────────────────────


def count_audio_streams(source_path: str) -> int:
    """Return number of audio streams in the source file."""
    raw = probe_file(source_path)
    return sum(1 for s in raw.get("streams", []) if s.get("codec_type") == "audio")


def format_command_preview(cmd: list[str]) -> str:
    """Format command list as a shell-safe string for UI preview."""
    return " ".join(shlex.quote(part) for part in cmd)


# ── Public command builders ───────────────────────────────────────────────────


def build_export_command(
    config: dict[str, Any],
    gpu_info: Optional[dict] = None,
) -> list[str]:
    """
    Validate the export config and return a preview of the Phase-1 command.

    Used by ``/export/preview`` (display) and ``/export/start`` (validation).
    The actual job execution is performed by ``run_export``, which runs two
    internal phases that are invisible to callers.
    """
    segments = config.get("segments", [])
    source_path = config.get("source_video_path", "")

    if not segments:
        raise ValueError("No segments provided")
    if not source_path:
        raise ValueError("source_video_path is required")
    if not os.path.isfile(source_path):
        raise FileNotFoundError(f"Source video not found: {source_path}")
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg not found in PATH")

    audio_stream_count = config.get("audio_stream_count")
    if audio_stream_count is None:
        audio_stream_count = count_audio_streams(source_path)

    # Return Phase-1 command as preview (most informative for the user)
    return build_cut_command(
        config, "/tmp/pcs_intermediate_preview.mp4", audio_stream_count
    )


# ── Internal phase builders ───────────────────────────────────────────────────


def _resolve_h264_encoder(config: dict[str, Any]) -> Optional[str]:
    """Return the H.264 GPU encoder to use for Phase 1, or None for software.

    Prefers the user's manual gpu_encoder override (mapped to its H.264 variant)
    so Phase 1 uses the same GPU vendor chosen for Phase 2.  Falls back to
    auto-detection via get_gpu_info().
    """
    manual = config.get("gpu_encoder") or ""
    if "nvenc" in manual:
        return "h264_nvenc"
    if "amf" in manual:
        return "h264_amf"
    if "qsv" in manual:
        return "h264_qsv"
    gpu_info = get_gpu_info()
    if gpu_info and gpu_info.get("type") != "software":
        return gpu_info.get("encoder_h264")
    return None


def build_cut_command(
    config: dict[str, Any],
    temp_path: str,
    audio_stream_count: Optional[int] = None,
    force_software: bool = False,
) -> list[str]:
    """
    Build Phase-1 command: filter_complex trim/atrim + concat → H.264 intra.

    The intermediate produced here is guaranteed to be concat-safe:
    H.264 with ``-bf 0`` (no B-frames) and ``-g 30`` (1 keyframe/s).
    Uses GPU (h264_nvenc/amf/qsv) when available, libx264 as fallback.
    Timestamps are reset to 0 via ``setpts/asetpts``.
    """
    segments = config.get("segments", [])
    source_path = config.get("source_video_path", "")

    if audio_stream_count is None:
        audio_stream_count = config.get("audio_stream_count")
    if audio_stream_count is None:
        audio_stream_count = count_audio_streams(source_path)

    gpu_encoder_h264 = None if force_software else _resolve_h264_encoder(config)

    filter_complex, map_args = build_filter_complex(segments, audio_stream_count, force_pix_fmt="yuv420p")
    intermediate_args = build_intermediate_args(audio_stream_count, gpu_encoder_h264)

    # No -hwaccel here: filter_complex uses CPU-only filters (trim/concat/setpts).
    # NVENC accepts yuv420p CPU frames directly — hwaccel cuda would conflict with
    # the software filtergraph and cause FFmpeg to exit non-zero → CPU fallback.
    ffmpeg_bin = shutil.which("ffmpeg") or "ffmpeg"
    return [
        ffmpeg_bin,
        "-y",
        "-i",
        source_path,
        "-filter_complex",
        filter_complex,
        *map_args,
        *intermediate_args,
        "-movflags",
        "+faststart",
        "-progress",
        "pipe:2",
        "-nostats",
        temp_path,
    ]


def build_encode_command(
    config: dict[str, Any],
    intermediate_path: str,
    force_software: bool = False,
) -> list[str]:
    """
    Build Phase-2 command: clean H.264 intermediate → user-selected codec.

    GPU (NVENC/AMF/QSV) is used when available and ``force_software=False``.
    Concat-safe params are applied via ``build_encoder_args``.
    """
    output_path = config.get("output_path", "output.mp4")
    video_codec = config.get("video_codec", "hevc")
    quality_profile = config.get("quality_profile", "balanced")
    output_format = config.get("format", "mp4")

    gpu_info = None if force_software else get_gpu_info()
    gpu_encoder = (
        None
        if force_software
        else resolve_gpu_encoder(video_codec, gpu_info, config.get("gpu_encoder"))
    )

    try:
        probe = probe_file(intermediate_path)
        has_audio = any(
            s.get("codec_type") == "audio" for s in probe.get("streams", [])
        )
    except Exception:
        has_audio = True  # safe default

    encoder_args = build_encoder_args(
        video_codec, quality_profile, gpu_encoder, has_audio
    )

    # No -hwaccel cuda: our intermediate is a CPU-decoded H.264 file.
    # NVENC accepts yuv420p CPU frames directly — adding -hwaccel cuda would
    # try to initialise CUDA surfaces for decoding, which conflicts with the
    # software input on some drivers (confirmed failing on Blackwell/RTX 5070).
    # Phase 1 encodes with h264_nvenc without -hwaccel and works fine.
    ffmpeg_bin = shutil.which("ffmpeg") or "ffmpeg"
    cmd = [ffmpeg_bin, "-y", "-i", intermediate_path, *encoder_args]

    if output_format in ("mp4", "mov"):
        cmd.extend(["-movflags", "+faststart"])

    cmd.extend(["-progress", "pipe:2", "-nostats", output_path])
    return cmd


# ── Progress-aware FFmpeg runner ──────────────────────────────────────────────


async def _run_phase(
    job: "ExportJob",
    cmd: list[str],
    phase_duration: float,
    progress_base: float = 0.0,
    progress_scale: float = 1.0,
) -> int:
    """
    Run one FFmpeg command, mapping its progress into a slice of 0–100.

    Args:
        progress_base:  starting percentage for this phase (e.g. 0.0 or 50.0)
        progress_scale: fraction of the full range owned by this phase (0.5 = 50 pp)
    """
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    buf: dict[str, str] = {}

    async def drain() -> None:
        assert proc.stderr is not None
        async for raw in proc.stderr:
            line = raw.decode("utf-8", errors="replace").strip()
            if "=" in line:
                k, _, v = line.partition("=")
                buf[k.strip()] = v.strip()
                parsed = parse_progress_block(buf)
                ct = parsed.get("current_time")
                if ct is not None:
                    phase_pct = estimate_progress(ct, phase_duration)
                    job.progress = progress_base + phase_pct * progress_scale
                    job.speed = parsed.get("speed")
                    job.fps = parsed.get("fps")
                    job.eta = estimate_eta(ct, phase_duration, job.speed)
            if job.status == "cancelled":
                proc.kill()
                return

    await asyncio.gather(drain())
    return await proc.wait()


# ── Main job executor ─────────────────────────────────────────────────────────


async def run_export(job: "ExportJob") -> None:
    """
    Execute the two-phase export pipeline for a queued job.

    Phase 1 (0 → 50 %)
        filter_complex trim/atrim/concat  →  H.264 intra intermediate
        GPU H.264 encoder when available, libx264 -bf 0 -g 30 fallback

    Phase 2 (50 → 100 %)
        H.264 intermediate  →  final output (HEVC / H.264 / AV1)
        GPU encoder with CPU fallback; concat-safe GOP params applied

    The intermediate temp file is always deleted in the ``finally`` block,
    covering success, cancellation, and unexpected errors.
    """
    config = job.config
    segments = config.get("segments", [])
    total_duration = sum(s["end"] - s["start"] for s in segments)
    if total_duration <= 0:
        total_duration = 1.0

    # Resolve audio stream count once — shared between both phases
    source_path = config.get("source_video_path", "")
    audio_stream_count = config.get("audio_stream_count")
    if audio_stream_count is None:
        audio_stream_count = count_audio_streams(source_path)
    # Store so Phase 1 doesn't re-probe
    config = {**config, "audio_stream_count": audio_stream_count}

    tmp_dir = tempfile.gettempdir()
    temp_path = os.path.join(tmp_dir, f"pcs_edit_{job.id}.mp4")

    try:
        # ── Phase 1: CUT → H.264 intra intermediate ───────────────────────────
        logger.info(
            "Export %s | Phase 1 — cut to intermediate (%.2f s, %d segment(s))",
            job.id,
            total_duration,
            len(segments),
        )
        cmd_p1 = build_cut_command(config, temp_path, audio_stream_count)
        logger.debug("Phase 1: %s", format_command_preview(cmd_p1))

        rc = await _run_phase(
            job,
            cmd_p1,
            phase_duration=total_duration,
            progress_base=0.0,
            progress_scale=0.5,
        )

        if job.status == "cancelled":
            logger.info("Export %s cancelled during Phase 1", job.id)
            return
        if rc != 0:
            # GPU Phase 1 failed — ask the user before falling back to slow CPU encode.
            logger.warning(
                "Export %s | Phase 1 GPU encode failed (code %d) — "
                "waiting for user confirmation to fall back to software encoder",
                job.id, rc,
            )
            job.status = "gpu_fallback_pending"
            job._fallback_event.clear()
            try:
                await asyncio.wait_for(job._fallback_event.wait(), timeout=300)
            except asyncio.TimeoutError:
                logger.warning("Export %s | fallback confirmation timed out — cancelling", job.id)
                job.status = "cancelled"
                return

            if not job.fallback_confirmed:
                logger.info("Export %s | user declined CPU fallback — cancelling", job.id)
                job.status = "cancelled"
                return

            job.status = "running"
            job.progress = 0.0
            job.speed = None
            job.fps = None
            job.eta = None

            cmd_p1_sw = build_cut_command(
                config, temp_path, audio_stream_count, force_software=True
            )
            logger.debug("Phase 1 (CPU fallback): %s", format_command_preview(cmd_p1_sw))

            rc = await _run_phase(
                job, cmd_p1_sw,
                phase_duration=total_duration,
                progress_base=0.0, progress_scale=0.5,
            )

            if job.status == "cancelled":
                return
            if rc != 0:
                raise RuntimeError(
                    f"Phase 1 (cut to intermediate) failed even with software "
                    f"fallback — FFmpeg exit code {rc}"
                )
        if not os.path.isfile(temp_path) or os.path.getsize(temp_path) < 4096:
            raise RuntimeError(
                "Phase 1 produced no valid intermediate file — "
                "check source video and segment boundaries"
            )

        logger.info(
            "Export %s | Phase 1 complete — intermediate: %s (%.1f MB)",
            job.id,
            os.path.basename(temp_path),
            os.path.getsize(temp_path) / 1_048_576,
        )

        # ── Phase 2: ENCODE → final output ────────────────────────────────────
        logger.info(
            "Export %s | Phase 2 — final encode (%s / %s)",
            job.id,
            config.get("video_codec", "hevc"),
            config.get("quality_profile", "balanced"),
        )
        cmd_p2 = build_encode_command(config, temp_path, force_software=False)
        logger.debug("Phase 2 (GPU): %s", format_command_preview(cmd_p2))

        rc = await _run_phase(
            job,
            cmd_p2,
            phase_duration=total_duration,
            progress_base=50.0,
            progress_scale=0.5,
        )

        if job.status == "cancelled":
            logger.info("Export %s cancelled during Phase 2", job.id)
            return

        if rc != 0:
            logger.warning(
                "Export %s | Phase 2 GPU encode failed (code %d) — "
                "auto-falling back to software encoder",
                job.id, rc,
            )
            # Encoder passed the probe but failed on real content (e.g. VRAM
            # limit on 4K HEVC).  Invalidate it so future exports in this
            # session skip it without trying GPU again.
            try:
                failed_enc = cmd_p2[cmd_p2.index("-c:v") + 1]
                invalidate_gpu_encoder(failed_enc)
            except (ValueError, IndexError):
                pass

            job.status = "running"
            job.progress = 50.0
            job.speed = None
            job.fps = None
            job.eta = None

            cmd_p2_sw = build_encode_command(config, temp_path, force_software=True)
            logger.debug("Phase 2 (CPU auto-fallback): %s", format_command_preview(cmd_p2_sw))

            rc = await _run_phase(
                job, cmd_p2_sw,
                phase_duration=total_duration,
                progress_base=50.0, progress_scale=0.5,
            )

            if job.status == "cancelled":
                return
            if rc != 0:
                raise RuntimeError(
                    f"Phase 2 final encode failed even with software fallback "
                    f"— FFmpeg exit code {rc}"
                )

        logger.info("Export %s | complete", job.id)

    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
                logger.debug("Export %s | deleted intermediate: %s", job.id, temp_path)
            except Exception as exc:
                logger.warning(
                    "Export %s | failed to delete intermediate %s: %s",
                    job.id,
                    temp_path,
                    exc,
                )
