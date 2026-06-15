"""Pre-merge compatibility analysis engine using FFprobe."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
from dataclasses import asdict, dataclass, field
from typing import Optional

logger = logging.getLogger("precisioncut.analysis.merge_compat")


# ── Data classes ──────────────────────────────────────────────────────────────


@dataclass
class VideoStream:
    codec_name: Optional[str] = None
    profile: Optional[str] = None
    level: Optional[int] = None
    width: Optional[int] = None
    height: Optional[int] = None
    fps: Optional[float] = None
    pix_fmt: Optional[str] = None
    color_space: Optional[str] = None
    color_range: Optional[str] = None
    color_transfer: Optional[str] = None
    color_primaries: Optional[str] = None
    bit_depth: Optional[int] = None
    timebase: Optional[str] = None
    sample_aspect_ratio: Optional[str] = None
    display_aspect_ratio: Optional[str] = None
    has_b_frames: Optional[int] = None
    refs: Optional[int] = None
    duration: Optional[float] = None


@dataclass
class AudioStream:
    codec_name: Optional[str] = None
    channels: Optional[int] = None
    sample_rate: Optional[int] = None
    sample_fmt: Optional[str] = None


@dataclass
class FileAnalysis:
    path: str = ""
    filename: str = ""
    container: Optional[str] = None
    duration: Optional[float] = None
    size: Optional[int] = None
    video: Optional[VideoStream] = None
    audio_streams: list = field(default_factory=list)
    has_valid_video: bool = False
    has_valid_audio: bool = False
    timestamp_issues: list = field(default_factory=list)
    error: Optional[str] = None


@dataclass
class CompatIssue:
    severity: str  # "critical" | "warning"
    field_name: str  # renamed from 'field' to avoid shadowing dataclasses.field
    description: str
    files_affected: list = field(default_factory=list)
    values: dict = field(default_factory=dict)
    possible_result: str = ""
    suggested_fix: str = ""


@dataclass
class CompatibilityReport:
    status: str = (
        "compatible"  # "compatible" | "compatible_with_reencode" | "merge_may_fail"
    )
    recommended_mode: str = "fast"  # "fast" | "safe" | "force"
    confidence: int = 100
    issues: list = field(default_factory=list)
    file_analyses: list = field(default_factory=list)
    summary: str = ""


# ── Helpers ───────────────────────────────────────────────────────────────────


def _parse_fps(avg_frame_rate: str) -> Optional[float]:
    if not avg_frame_rate or avg_frame_rate in ("0/0", "0", ""):
        return None
    try:
        if "/" in avg_frame_rate:
            num, den = avg_frame_rate.split("/")
            d = int(den)
            return round(int(num) / d, 4) if d else None
        return round(float(avg_frame_rate), 4)
    except (ValueError, ZeroDivisionError):
        return None


def _bit_depth(pix_fmt: Optional[str]) -> int:
    if not pix_fmt:
        return 8
    for n in (16, 14, 12, 10):
        if f"p{n}" in pix_fmt or f"{n}le" in pix_fmt or f"{n}be" in pix_fmt:
            return n
    return 8


def _is_hdr(v: Optional[VideoStream]) -> bool:
    if not v:
        return False
    ct = (v.color_transfer or "").lower()
    cp = (v.color_primaries or "").lower()
    return ct in {"smpte2084", "arib-std-b67", "bt2020-10", "bt2020-12"} or cp in {
        "bt2020"
    }


async def _ffprobe(args: list) -> Optional[dict]:
    exe = shutil.which("ffprobe")
    if not exe:
        return None
    try:
        proc = await asyncio.create_subprocess_exec(
            exe,
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=30.0)
        return json.loads(stdout.decode("utf-8", errors="replace"))
    except Exception:
        return None


async def _check_pts(path: str) -> list:
    """Check first 30 video packets for PTS/DTS issues."""
    issues = []
    data = await _ffprobe(
        [
            "-v",
            "quiet",
            "-select_streams",
            "v:0",
            "-show_packets",
            "-read_intervals",
            "%+#30",
            "-print_format",
            "json",
            path,
        ]
    )
    if not data:
        return issues

    packets = data.get("packets", [])
    pts_list = []
    has_missing_pts = False
    has_invalid_dts = False

    for pkt in packets:
        pts = pkt.get("pts")
        if pts is None or pts == "N/A":
            has_missing_pts = True
            break
        try:
            pts_list.append(int(pts))
        except (ValueError, TypeError):
            pass
        dts = pkt.get("dts")
        if dts == "N/A":
            has_invalid_dts = True
            break

    if has_missing_pts:
        issues.append(
            "Missing PTS values — timestamps are absent from the video stream"
        )
    if has_invalid_dts:
        issues.append("Invalid DTS values (N/A) — decode timestamps are broken")

    # Non-zero start PTS causes discontinuity when concatenating
    if pts_list and pts_list[0] > 90000:
        issues.append(
            f"Non-zero start PTS ({pts_list[0]}) — will create a timestamp gap "
            "when this clip follows another, causing desync or black frames"
        )

    return issues


# ── File analysis ─────────────────────────────────────────────────────────────


async def analyze_file(path: str) -> FileAnalysis:
    """Deep-probe a single video file and return a FileAnalysis."""
    fa = FileAnalysis(path=path, filename=os.path.basename(path))

    if not shutil.which("ffprobe"):
        fa.error = "ffprobe not found in PATH"
        return fa
    if not os.path.isfile(path):
        fa.error = "File not found"
        return fa

    try:
        fa.size = os.path.getsize(path)
    except OSError:
        pass

    data = await _ffprobe(
        [
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_streams",
            "-show_format",
            path,
        ]
    )
    if not data:
        fa.error = "FFprobe returned no data — file may be corrupted"
        return fa

    fmt = data.get("format", {})
    fa.container = fmt.get("format_name")
    try:
        fa.duration = float(fmt.get("duration") or 0) or None
    except (ValueError, TypeError):
        pass

    for stream in data.get("streams", []):
        ctype = stream.get("codec_type", "")

        if ctype == "video" and fa.video is None:
            pix_fmt = stream.get("pix_fmt")
            v = VideoStream(
                codec_name=stream.get("codec_name"),
                profile=stream.get("profile"),
                level=stream.get("level"),
                width=stream.get("width"),
                height=stream.get("height"),
                fps=_parse_fps(stream.get("avg_frame_rate") or ""),
                pix_fmt=pix_fmt,
                color_space=stream.get("color_space"),
                color_range=stream.get("color_range"),
                color_transfer=stream.get("color_transfer"),
                color_primaries=stream.get("color_primaries"),
                bit_depth=_bit_depth(pix_fmt),
                timebase=stream.get("time_base"),
                sample_aspect_ratio=stream.get("sample_aspect_ratio"),
                display_aspect_ratio=stream.get("display_aspect_ratio"),
                has_b_frames=stream.get("has_b_frames"),
                refs=stream.get("refs"),
            )
            try:
                v.duration = float(stream.get("duration") or 0) or None
            except (ValueError, TypeError):
                pass
            fa.video = v
            fa.has_valid_video = True

        elif ctype == "audio":
            fa.has_valid_audio = True
            try:
                sr = int(stream.get("sample_rate") or 0) or None
            except (ValueError, TypeError):
                sr = None
            fa.audio_streams.append(
                AudioStream(
                    codec_name=stream.get("codec_name"),
                    channels=stream.get("channels"),
                    sample_rate=sr,
                    sample_fmt=stream.get("sample_fmt"),
                )
            )

    if fa.has_valid_video:
        fa.timestamp_issues = await _check_pts(path)

    return fa


# ── Compatibility check ───────────────────────────────────────────────────────


def _issue(
    report: CompatibilityReport,
    severity: str,
    field_name: str,
    description: str,
    values: dict,
    possible_result: str,
    suggested_fix: str,
):
    report.issues.append(
        CompatIssue(
            severity=severity,
            field_name=field_name,
            description=description,
            files_affected=list(values.keys()),
            values=values,
            possible_result=possible_result,
            suggested_fix=suggested_fix,
        )
    )


def check_compatibility(analyses: list) -> CompatibilityReport:
    """Compare FileAnalysis objects and return a CompatibilityReport."""
    report = CompatibilityReport(file_analyses=analyses)

    for fa in analyses:
        if fa.error:
            _issue(
                report,
                "critical",
                "probe_error",
                f"Could not probe: {fa.filename}",
                {fa.filename: fa.error or "unknown error"},
                "File cannot be included in merge",
                "Verify the file is a valid, non-corrupted video",
            )

    valid = [fa for fa in analyses if fa.video is not None and not fa.error]
    if len(valid) < 2:
        report.status = "merge_may_fail"
        report.recommended_mode = "force"
        report.confidence = 0
        report.summary = "Not enough valid video files to compare."
        return report

    def vmap(fn) -> dict:
        return {fa.filename: str(fn(fa)) for fa in valid}

    # 1. Video codec
    v = vmap(lambda fa: fa.video.codec_name or "?")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "critical",
            "video_codec",
            "Video codec mismatch",
            v,
            "Merge failure or corrupted output",
            "Re-encode all files to the same codec (H.264 or H.265)",
        )

    # 2. Resolution
    v = vmap(lambda fa: f"{fa.video.width}x{fa.video.height}")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "critical",
            "resolution",
            "Resolution mismatch",
            v,
            "Black bars, stretching, or merge failure",
            "Scale all videos to a common resolution before merging",
        )

    # 3. Pixel format
    v = vmap(lambda fa: fa.video.pix_fmt or "?")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "critical",
            "pix_fmt",
            "Pixel format mismatch",
            v,
            "Black video, color corruption, or visual artifacts after merge",
            "Normalize pixel format to yuv420p before merging",
        )

    # 4. HDR vs SDR
    v = vmap(lambda fa: "HDR" if _is_hdr(fa.video) else "SDR")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "critical",
            "hdr_sdr_mix",
            "HDR and SDR content mixed",
            v,
            "Color shift, washed-out or over-saturated segments",
            "Convert all clips to the same color space (all SDR or all HDR)",
        )

    # 5. Codec profile (hidden incompatibility)
    v = vmap(lambda fa: fa.video.profile or "?")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "critical",
            "codec_profile",
            "Codec profile mismatch",
            v,
            "Decoder confusion — black frames or freezing at clip boundaries",
            "Re-encode all files to a consistent codec profile",
        )

    # 6. Codec level
    v = vmap(lambda fa: str(fa.video.level) if fa.video.level else "?")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "warning",
            "codec_level",
            "Codec level mismatch",
            v,
            "Possible decoder issues on some devices",
            "Re-encode to a consistent codec level",
        )

    # 7. Timebase (hidden incompatibility)
    v = vmap(lambda fa: fa.video.timebase or "?")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "critical",
            "timebase",
            "Video timebase mismatch — hidden incompatibility",
            v,
            "Audio/video desynchronization or corrupted timestamps after merge",
            "Re-encode to normalize the timebase (typically 1/90000)",
        )

    # 8. FPS
    v = vmap(lambda fa: str(fa.video.fps) if fa.video.fps else "?")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "warning",
            "fps",
            "Frame rate mismatch",
            v,
            "Speed variations or frame duplication in merged output",
            "Normalize frame rate to a common value (e.g., 30fps)",
        )

    # 9. Bit depth
    v = vmap(lambda fa: str(fa.video.bit_depth) if fa.video.bit_depth else "?")
    if len(set(v.values())) > 1:
        _issue(
            report,
            "critical",
            "bit_depth",
            "Bit depth mismatch",
            v,
            "Color banding, corruption, or merge failure",
            "Re-encode all files to the same bit depth (8-bit recommended)",
        )

    # 10. B-frames (hidden incompatibility — causes classic black-video-on-3rd-clip)
    v = vmap(lambda fa: str(fa.video.has_b_frames or 0))
    if len(set(v.values())) > 1:
        _issue(
            report,
            "critical",
            "b_frames",
            "B-frame usage inconsistency — hidden incompatibility",
            v,
            "Video corruption or black frames at clip boundaries "
            "(classic 3-clip black video issue)",
            "Re-encode all clips with consistent B-frame settings",
        )

    # 11. Reference frames (hidden incompatibility)
    v = vmap(lambda fa: str(fa.video.refs or "?"))
    if len(set(v.values())) > 1:
        _issue(
            report,
            "warning",
            "refs",
            "Reference frame count mismatch — hidden incompatibility",
            v,
            "Possible visual corruption at clip boundaries",
            "Re-encode with a consistent reference frame count",
        )

    # 12. Audio codec
    v = vmap(
        lambda fa: fa.audio_streams[0].codec_name if fa.audio_streams else "no_audio"
    )
    if len(set(v.values())) > 1:
        _issue(
            report,
            "warning",
            "audio_codec",
            "Audio codec mismatch",
            v,
            "Audio glitches or silence at clip boundaries",
            "Re-encode audio to a common codec (AAC recommended)",
        )

    # 13. Audio channels
    v = vmap(
        lambda fa: str(fa.audio_streams[0].channels) if fa.audio_streams else "none"
    )
    if len(set(v.values())) > 1:
        _issue(
            report,
            "warning",
            "audio_channels",
            "Audio channel count mismatch",
            v,
            "Audio may be silent or incorrect after merge",
            "Normalize audio channels before merging",
        )

    # 14. Sample rate
    v = vmap(
        lambda fa: str(fa.audio_streams[0].sample_rate) if fa.audio_streams else "none"
    )
    if len(set(v.values())) > 1:
        _issue(
            report,
            "warning",
            "sample_rate",
            "Audio sample rate mismatch",
            v,
            "Audio pitch shift or desynchronization after merge",
            "Resample audio to 48000 Hz",
        )

    # 15. Timestamp issues (PTS/DTS problems)
    for fa in valid:
        for ts in fa.timestamp_issues:
            _issue(
                report,
                "critical",
                "timestamps",
                f"Timestamp problem in {fa.filename}",
                {fa.filename: ts},
                "Video freezing, black frames, or audio desync at this clip boundary",
                "Regenerate timestamps: ffmpeg -fflags +genpts -i input.mp4 -c copy fixed.mp4",
            )

    # 16. No valid video track
    for fa in analyses:
        if not fa.has_valid_video and not fa.error:
            _issue(
                report,
                "critical",
                "no_video",
                f"No valid video stream in {fa.filename}",
                {fa.filename: "no video stream"},
                "Cannot merge: clip contributes no video data",
                "Verify the file is a valid video container",
            )

    # ── Overall status ────────────────────────────────────────────────────────
    n_crit = sum(1 for i in report.issues if i.severity == "critical")
    n_warn = sum(1 for i in report.issues if i.severity == "warning")

    if n_crit == 0 and n_warn == 0:
        report.status = "compatible"
        report.recommended_mode = "fast"
        report.confidence = 99
        report.summary = "All files are fully compatible. Direct copy merge available."
    elif n_crit == 0:
        report.status = "compatible_with_reencode"
        report.recommended_mode = "safe"
        report.confidence = max(70, 95 - n_warn * 5)
        report.summary = (
            f"{n_warn} minor issue(s) detected. "
            "Re-encoding recommended for a clean merge."
        )
    else:
        report.status = "merge_may_fail"
        report.recommended_mode = "force"
        report.confidence = max(20, 75 - n_crit * 12 - n_warn * 3)
        report.summary = (
            f"{n_crit} critical issue(s) and {n_warn} warning(s) detected. "
            "Force merge with full re-encode is required."
        )

    return report


def report_to_dict(report: CompatibilityReport) -> dict:
    """Convert a CompatibilityReport to a plain dict for JSON serialization."""
    return asdict(report)
