"""Export quality profiles and encoder argument builders."""

from __future__ import annotations

from typing import Optional

QualityProfile = str  # maximum | balanced | fast
VideoCodec = str  # h264 | hevc | av1

QUALITY_PROFILES: dict[str, dict[str, str | int]] = {
    "maximum": {
        "label": "Maximum Quality",
        "cq": "18",
        "preset": "p7",
        "sw_crf": "18",
        "sw_preset": "slow",
    },
    "balanced": {
        "label": "Balanced",
        "cq": "23",
        "preset": "p5",
        "sw_crf": "23",
        "sw_preset": "medium",
    },
    "fast": {
        "label": "High Speed",
        "cq": "28",
        "preset": "p1",
        "sw_crf": "28",
        "sw_preset": "fast",
    },
}

SOFTWARE_CODECS: dict[str, str] = {
    "h264": "libx264",
    "hevc": "libx265",
    "av1": "libaom-av1",
}

# ── Intermediate (edit-layer) configuration ───────────────────────────────────

#: One keyframe per second at 30 fps — clean concatenation points without
#: resorting to all-intra encoding (which would balloon file sizes).
INTERMEDIATE_GOP: int = 30
INTERMEDIATE_CRF: int = 14  # near-lossless quality for the temp file
INTERMEDIATE_PRESET: str = "fast"  # good quality/speed tradeoff for temp


def build_intermediate_args(
    audio_stream_count: int = 1,
    gpu_encoder_h264: Optional[str] = None,
) -> list[str]:
    """
    Build FFmpeg encoder args for the H.264 intra-friendly intermediate format.

    This is the *mandatory edit layer* inserted between the cutting step and
    the final encode.  Every segment produced by this layer is guaranteed to
    have identical stream properties:

    * H.264 encoder  — GPU (h264_nvenc/amf/qsv) when available, libx264 fallback
    * ``-bf 0``      — **zero B-frames**: eliminates RPS/NALU/zero-refs issues
                       that appear when HEVC segments are concatenated
    * ``-g 30``      — keyframe every 30 frames (~1 s at 30 fps)
    * ``yuv420p``    — universal pixel format; no HDR edge cases
    * ``pcm_s16le``  — lossless audio; zero generation loss in the edit layer

    HEVC is NEVER used as the intermediate format — only in the final output.
    """
    if gpu_encoder_h264 and "nvenc" in gpu_encoder_h264:
        args = [
            "-c:v",
            gpu_encoder_h264,
            "-g",
            str(INTERMEDIATE_GOP),
            "-bf",
            "0",
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "p4",
            "-rc",
            "vbr",
            "-cq",
            str(INTERMEDIATE_CRF),
            "-rc-lookahead",
            "0",
        ]
    elif gpu_encoder_h264 and "amf" in gpu_encoder_h264:
        args = [
            "-c:v",
            gpu_encoder_h264,
            "-g",
            str(INTERMEDIATE_GOP),
            "-bf",
            "0",
            "-pix_fmt",
            "yuv420p",
            "-quality",
            "quality",
            "-rc",
            "cqp",
            "-qp_i",
            str(INTERMEDIATE_CRF),
            "-qp_p",
            str(INTERMEDIATE_CRF),
        ]
    elif gpu_encoder_h264 and "qsv" in gpu_encoder_h264:
        args = [
            "-c:v",
            gpu_encoder_h264,
            "-g",
            str(INTERMEDIATE_GOP),
            "-bf",
            "0",
            "-pix_fmt",
            "yuv420p",
            "-global_quality",
            str(INTERMEDIATE_CRF),
        ]
    else:
        # Software fallback
        args = [
            "-c:v",
            "libx264",
            "-g",
            str(INTERMEDIATE_GOP),
            "-bf",
            "0",
            "-pix_fmt",
            "yuv420p",
            "-preset",
            INTERMEDIATE_PRESET,
            "-crf",
            str(INTERMEDIATE_CRF),
        ]

    if audio_stream_count > 0:
        args.extend(["-c:a", "pcm_s16le"])
    return args


def build_concat_safe_params(
    video_codec: VideoCodec = "hevc",
    gpu_encoder: Optional[str] = None,
) -> list[str]:
    """
    Extra FFmpeg params applied to *every* final encode so the output file is
    safe for future concatenation with ``-c copy``.

    Without these, HEVC segments produced across multiple sessions (some GPU,
    some CPU) can have incompatible B-frame reference-picture structures that
    cause black frames or freezing when concatenated.

    Rules applied
    -------------
    ``-bf 0``            zero B-frames → no complex Reference Picture Sets
    ``-g 60``            deterministic 2-second GOP at 30 fps
    ``-scenecut 0``      no adaptive keyframes → fully predictable structure
    ``-rc-lookahead 0``  (NVENC only) disable speculative look-ahead encoding
    """
    if gpu_encoder and "nvenc" in gpu_encoder:
        # -no-scenecut is the NVENC-native option; -scenecut is libx264/libx265 only
        return ["-g", "60", "-bf", "0", "-rc-lookahead", "0", "-no-scenecut", "1"]
    if gpu_encoder and ("amf" in gpu_encoder or "qsv" in gpu_encoder):
        return ["-g", "60", "-bf", "0"]
    # Software path
    if video_codec == "av1":
        return ["-g", "60"]  # libaom-av1 uses different param syntax
    if video_codec == "hevc":
        return ["-x265-params", "keyint=60:bframes=0:no-open-gop=1:scenecut=0"]
    # h264 / libx264
    return ["-g", "60", "-bf", "0"]


def resolve_gpu_encoder(
    video_codec: VideoCodec,
    gpu_info: Optional[dict] = None,
    override: Optional[str] = None,
) -> Optional[str]:
    """Pick GPU encoder name from detected GPU info, or None for software."""
    if override:
        return override
    if not gpu_info or gpu_info.get("type") == "software":
        return None

    key_map = {
        "h264": "encoder_h264",
        "hevc": "encoder_hevc",
        "av1": "encoder_av1",
    }
    encoder_key = key_map.get(video_codec, "encoder_hevc")
    return gpu_info.get(encoder_key)


def build_encoder_args(
    video_codec: VideoCodec = "hevc",
    quality_profile: QualityProfile = "balanced",
    gpu_encoder: Optional[str] = None,
    has_audio: bool = True,
) -> list[str]:
    """Return FFmpeg encoder arguments for the selected profile and encoder.

    Concat-safe GOP parameters (``build_concat_safe_params``) are appended
    automatically so every PrecisionCut export is safe for future ``-c copy``
    concatenation.
    """
    profile = QUALITY_PROFILES.get(quality_profile, QUALITY_PROFILES["balanced"])
    args: list[str] = []

    if gpu_encoder and "nvenc" in gpu_encoder:
        args.extend(
            [
                "-c:v",
                gpu_encoder,
                "-rc",
                "vbr",
                "-cq",
                str(profile["cq"]),
                "-preset",
                str(profile["preset"]),
            ]
        )
    elif gpu_encoder and "amf" in gpu_encoder:
        quality = "quality" if quality_profile == "maximum" else "balanced"
        if quality_profile == "fast":
            quality = "speed"
        args.extend(["-c:v", gpu_encoder, "-quality", quality])
    elif gpu_encoder and "qsv" in gpu_encoder:
        args.extend(
            [
                "-c:v",
                gpu_encoder,
                "-global_quality",
                str(profile["cq"]),
            ]
        )
    else:
        sw_codec = SOFTWARE_CODECS.get(video_codec, "libx265")
        sw_preset = str(profile["sw_preset"])
        if sw_codec == "libaom-av1":
            sw_preset = "6" if quality_profile == "maximum" else "8"
        args.extend(
            [
                "-c:v",
                sw_codec,
                "-crf",
                str(profile["sw_crf"]),
                "-preset",
                sw_preset,
            ]
        )

    # Append concat-safe parameters to every final encode
    args.extend(build_concat_safe_params(video_codec, gpu_encoder))

    if has_audio:
        args.extend(["-c:a", "aac", "-b:a", "192k"])

    return args
