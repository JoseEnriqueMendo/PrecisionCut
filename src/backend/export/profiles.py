"""Export quality profiles and encoder argument builders."""

from __future__ import annotations

from typing import Optional

QualityProfile = str  # maximum | balanced | fast
VideoCodec = str       # h264 | hevc | av1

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
    """Return FFmpeg encoder arguments for the selected profile and encoder."""
    profile = QUALITY_PROFILES.get(quality_profile, QUALITY_PROFILES["balanced"])
    args: list[str] = []

    if gpu_encoder and "nvenc" in gpu_encoder:
        args.extend([
            "-c:v", gpu_encoder,
            "-rc", "vbr",
            "-cq", str(profile["cq"]),
            "-preset", str(profile["preset"]),
        ])
    elif gpu_encoder and "amf" in gpu_encoder:
        quality = "quality" if quality_profile == "maximum" else "balanced"
        if quality_profile == "fast":
            quality = "speed"
        args.extend(["-c:v", gpu_encoder, "-quality", quality])
    elif gpu_encoder and "qsv" in gpu_encoder:
        args.extend([
            "-c:v", gpu_encoder,
            "-global_quality", str(profile["cq"]),
        ])
    else:
        sw_codec = SOFTWARE_CODECS.get(video_codec, "libx265")
        sw_preset = str(profile["sw_preset"])
        if sw_codec == "libaom-av1":
            sw_preset = "6" if quality_profile == "maximum" else "8"
        args.extend([
            "-c:v", sw_codec,
            "-crf", str(profile["sw_crf"]),
            "-preset", sw_preset,
        ])

    if has_audio:
        args.extend(["-c:a", "aac", "-b:a", "192k"])

    return args
