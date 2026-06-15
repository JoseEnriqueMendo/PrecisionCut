"""FFmpeg progress parsing utilities.

FFmpeg outputs key=value lines when invoked with -progress pipe:2.
This module parses those lines into structured progress data.
"""

import re
from typing import Optional


def parse_time(time_str: str) -> Optional[float]:
    """Parse HH:MM:SS.mmm or seconds string → float seconds."""
    if not time_str or time_str == "N/A":
        return None
    # HH:MM:SS.mmm format
    m = re.match(r"(\d+):(\d+):(\d+)\.(\d+)", time_str)
    if m:
        h, mn, s, ms = int(m[1]), int(m[2]), int(m[3]), int(m[4])
        return h * 3600 + mn * 60 + s + ms / (10 ** len(m[4]))
    # plain seconds
    try:
        return float(time_str)
    except ValueError:
        return None


def parse_speed(speed_str: str) -> Optional[float]:
    """Parse '2.50x' → 2.5."""
    if not speed_str or speed_str == "N/A":
        return None
    try:
        return float(speed_str.rstrip("x"))
    except ValueError:
        return None


def parse_progress_block(buf: dict) -> dict:
    """
    Convert a key=value buffer from FFmpeg -progress output into a
    structured dict ready for the frontend.

    Expected keys in buf: out_time_us, speed, fps, bitrate, progress
    """
    out_time_us = buf.get("out_time_us")
    current_time = None
    if out_time_us:
        try:
            current_time = int(out_time_us) / 1_000_000
        except (ValueError, TypeError):
            pass

    # Also try out_time string
    if current_time is None:
        current_time = parse_time(buf.get("out_time", ""))

    speed = parse_speed(buf.get("speed", ""))
    fps_str = buf.get("fps", "")
    fps = None
    try:
        fps = float(fps_str) if fps_str and fps_str != "N/A" else None
    except ValueError:
        pass

    return {
        "current_time": current_time,
        "speed": speed,
        "fps": fps,
        "is_end": buf.get("progress", "") == "end",
    }


def estimate_progress(current_time: Optional[float], total_duration: float) -> float:
    """Return 0.0 – 100.0 progress percentage."""
    if current_time is None or total_duration <= 0:
        return 0.0
    return min(100.0, (current_time / total_duration) * 100)


def estimate_eta(
    current_time: Optional[float],
    total_duration: float,
    speed: Optional[float],
) -> Optional[float]:
    """Return estimated seconds remaining, or None if unknown."""
    if current_time is None or speed is None or speed <= 0:
        return None
    remaining = total_duration - current_time
    if remaining <= 0:
        return 0.0
    return remaining / speed
