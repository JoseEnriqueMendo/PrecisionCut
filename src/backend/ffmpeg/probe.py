"""FFprobe wrapper for extracting video metadata."""

import json
import subprocess
import shutil
import os
from typing import Optional


def _ffprobe_path() -> str:
    path = shutil.which("ffprobe")
    if not path:
        raise RuntimeError("ffprobe not found in PATH. Please install FFmpeg.")
    return path


def probe_file(file_path: str) -> dict:
    """Run ffprobe on a file and return parsed JSON output."""
    cmd = [
        _ffprobe_path(),
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        file_path,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if result.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {result.stderr}")
    return json.loads(result.stdout)


def extract_metadata(file_path: str) -> dict:
    """Extract structured metadata from a video file."""
    raw = probe_file(file_path)

    fmt = raw.get("format", {})
    streams = raw.get("streams", [])

    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    if not video_stream:
        raise ValueError("No video stream found in file")

    # Parse FPS from r_frame_rate fraction e.g. "30000/1001"
    fps = 0.0
    r_frame_rate = video_stream.get("r_frame_rate", "0/1")
    try:
        num, den = r_frame_rate.split("/")
        fps = float(num) / float(den) if float(den) != 0 else 0.0
    except (ValueError, ZeroDivisionError):
        fps = 0.0

    duration = float(fmt.get("duration", 0) or video_stream.get("duration", 0) or 0)
    total_frames = int(duration * fps) if fps > 0 else 0

    file_size = os.path.getsize(file_path)

    return {
        "path": file_path,
        "duration": duration,
        "size": file_size,
        "format_name": fmt.get("format_name", ""),
        "bit_rate": int(fmt.get("bit_rate", 0) or 0),
        "video_codec": video_stream.get("codec_name", "unknown"),
        "audio_codec": audio_stream.get("codec_name", "unknown") if audio_stream else "none",
        "width": int(video_stream.get("width", 0)),
        "height": int(video_stream.get("height", 0)),
        "fps": fps,
        "total_frames": total_frames,
        "streams": [
            {
                "index": s.get("index"),
                "codec_name": s.get("codec_name"),
                "codec_type": s.get("codec_type"),
                "width": s.get("width"),
                "height": s.get("height"),
                "bit_rate": int(s.get("bit_rate", 0) or 0),
                "sample_rate": int(s.get("sample_rate", 0) or 0),
                "channels": s.get("channels"),
            }
            for s in streams
        ],
    }
