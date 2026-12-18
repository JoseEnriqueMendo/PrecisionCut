"""FFmpeg filter_complex builder for frame-perfect segment concat."""

from __future__ import annotations

from typing import Any, Optional


def _seg_time(value: float) -> str:
    """Format segment boundary for FFmpeg (strip trailing zeros)."""
    return f"{value:.6f}".rstrip("0").rstrip(".")


def build_filter_complex(
    segments: list[dict[str, Any]],
    audio_stream_count: int = 1,
    force_pix_fmt: Optional[str] = None,
) -> tuple[str, list[str]]:
    """
    Build filter_complex + map args for trim/atrim + concat export.

    Single audio (default):
      [0:v]trim... [vN]; [0:a:0]atrim... [aN];
      [v0][a0][v1][a1]...concat=n=N:v=1:a=1[v][a]

    Multiple audio tracks: separate concat per track, mapped as [out_a0], [out_a1], ...
    No audio: video-only concat to [v].
    """
    if not segments:
        raise ValueError("No segments provided")
    if audio_stream_count < 0:
        raise ValueError("audio_stream_count must be >= 0")

    n = len(segments)
    parts: list[str] = []
    v_tags: list[str] = []

    fmt_filter = f",format={force_pix_fmt}" if force_pix_fmt else ""
    for i, seg in enumerate(segments):
        start = _seg_time(float(seg["start"]))
        end = _seg_time(float(seg["end"]))
        v_tag = f"v{i}"
        parts.append(
            f"[0:v]trim=start={start}:end={end},setpts=PTS-STARTPTS{fmt_filter}[{v_tag}]"
        )
        v_tags.append(f"[{v_tag}]")

    a_tags_by_stream: list[list[str]] = []
    for j in range(audio_stream_count):
        stream_tags: list[str] = []
        for i, seg in enumerate(segments):
            start = _seg_time(float(seg["start"]))
            end = _seg_time(float(seg["end"]))
            a_tag = f"a{j}_{i}"
            parts.append(
                f"[0:a:{j}]atrim=start={start}:end={end},asetpts=PTS-STARTPTS[{a_tag}]"
            )
            stream_tags.append(f"[{a_tag}]")
        a_tags_by_stream.append(stream_tags)

    if audio_stream_count == 0:
        parts.append(f"{''.join(v_tags)}concat=n={n}:v=1:a=0[v]")
        map_args = ["-map", "[v]"]
    elif audio_stream_count == 1:
        a_tags = a_tags_by_stream[0]
        interleaved: list[str] = []
        for i in range(n):
            interleaved.append(v_tags[i])
            interleaved.append(a_tags[i])
        parts.append(f"{''.join(interleaved)}concat=n={n}:v=1:a=1[v][a]")
        map_args = ["-map", "[v]", "-map", "[a]"]
    else:
        parts.append(f"{''.join(v_tags)}concat=n={n}:v=1:a=0[v]")
        map_args = ["-map", "[v]"]
        for j, tags in enumerate(a_tags_by_stream):
            out_tag = f"out_a{j}"
            parts.append(f"{''.join(tags)}concat=n={n}:v=0:a=1[{out_tag}]")
            map_args.extend(["-map", f"[{out_tag}]"])

    filter_complex = ";\n".join(parts)
    return filter_complex, map_args
