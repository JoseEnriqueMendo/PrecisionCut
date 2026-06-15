"""FFmpeg command runner with progress streaming."""

import asyncio
import re
import shutil
import subprocess
from typing import AsyncIterator, Optional, Callable


def _ffmpeg_path() -> str:
    path = shutil.which("ffmpeg")
    if not path:
        raise RuntimeError("ffmpeg not found in PATH. Please install FFmpeg.")
    return path


def run_ffmpeg(args: list, timeout: Optional[int] = None) -> subprocess.CompletedProcess:
    """Run an FFmpeg command synchronously and return the result."""
    cmd = [_ffmpeg_path(), "-y"] + args
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)


async def run_ffmpeg_async(
    args: list,
    on_progress: Optional[Callable[[dict], None]] = None,
) -> int:
    """
    Run an FFmpeg command asynchronously and yield progress updates.
    Returns the exit code.
    """
    cmd = [_ffmpeg_path(), "-y", "-progress", "pipe:2", "-nostats"] + args
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )

    progress_buf = {}

    async def read_stderr():
        assert proc.stderr is not None
        async for line in proc.stderr:
            text = line.decode("utf-8", errors="replace").strip()
            _parse_progress_line(text, progress_buf)
            if on_progress and progress_buf:
                on_progress(dict(progress_buf))

    await asyncio.gather(read_stderr())
    await proc.wait()
    return proc.returncode


def _parse_progress_line(line: str, buf: dict) -> None:
    """Parse a key=value progress line from FFmpeg -progress output."""
    if "=" in line:
        key, _, value = line.partition("=")
        buf[key.strip()] = value.strip()
