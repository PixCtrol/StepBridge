"""StepBridge weight-package resolution.

Every released weight directory carries a ``stepbridge_config.json``:

    {
      "name": "smd-wan2.1-1.3b-2step",
      "base_model": "Wan-AI/Wan2.1-T2V-1.3B-Diffusers",
      "backbone": {"type": "base"},
      "official_sinusoidal": false,
      "lora": {"file": "weights.safetensors", "rank": 256, "alpha": 256},
      "sampler": {"type": "euler", "steps": 2, "shift": 5.0,
                  "final_step_size_scale": 1.0},
      "input_shape": [16, 21, 60, 104],
      "fps": 16
    }

``backbone.type`` is one of:

* ``base``   — fuse onto the plain Wan2.1 base transformer (SMD students);
* ``self``   — the directory itself holds ``model.safetensors`` (bridges);
* ``bridge`` — download ``file`` from the StepBridge bridge repository;
* ``path``   — an externally supplied backbone (ADV / rCM conversions),
               passed via ``--backbone``.

Raw training exports (``lora_export/`` with ``adapter_config.json`` +
``bundle.json``) are also accepted, which keeps the released inference code
verifiable against the exact training checkpoints.
"""

import json
from pathlib import Path

BRIDGE_REPO = "VisualGenMi/StepBridge-4step-bridge"


def resolve_weights_dir(weights, model=None) -> Path:
    """Resolve a local directory or a HuggingFace repo id to a local weights dir."""
    path = Path(str(weights))
    if path.is_dir():
        if model is not None:
            path = path / model
            if not path.is_dir():
                raise ValueError(f"--model {model!r} not found under {weights}")
        return path
    from huggingface_hub import snapshot_download

    patterns = [f"{model}/*"] if model else None
    local = snapshot_download(str(weights), allow_patterns=patterns)
    root = Path(local)
    return (root / model) if model else root


def load_config(weights_dir: Path, backbone_override=None) -> dict:
    """Load the package config, synthesizing one for raw training exports."""
    weights_dir = Path(weights_dir)
    config_path = weights_dir / "stepbridge_config.json"
    if config_path.exists():
        config = json.loads(config_path.read_text())
    elif (weights_dir / "bundle.json").exists() and (weights_dir / "adapter_config.json").exists():
        bundle = json.loads((weights_dir / "bundle.json").read_text())
        adapter = json.loads((weights_dir / "adapter_config.json").read_text())
        sampler = bundle["sampler"]
        init_ckpt = str(bundle.get("student_init_checkpoint") or "")
        # The official-Wan sinusoidal convention is scoped to the frozen bridge
        # nets in training; the two-step student always runs the diffusers
        # convention, even when initialised from a bridge checkpoint.
        config = {
            "name": weights_dir.parent.name + "/" + weights_dir.name,
            "base_model": adapter.get("base_model") or bundle["model_id"],
            "backbone": {"type": "path"} if init_ckpt else {"type": "base"},
            "backbone_path": init_ckpt,
            "official_sinusoidal": False,
            "lora": {"file": "weights.safetensors", "rank": int(adapter["r"]), "alpha": float(adapter["lora_alpha"])},
            "sampler": {
                "type": "euler",
                "steps": int(sampler["student_sample_steps"]),
                "shift": float(bundle["noise_scheduler"]["shift"]),
                "final_step_size_scale": float(sampler["final_step_size_scale"]),
            },
            "input_shape": list(sampler["input_shape"]),
            "fps": 16,
        }
    else:
        raise ValueError(
            f"{weights_dir} is not a StepBridge weight package "
            "(missing stepbridge_config.json / bundle.json)"
        )
    if backbone_override:
        config["backbone"] = {"type": "path"}
        config["backbone_path"] = backbone_override
    return config


def resolve_backbone(config: dict, weights_dir: Path):
    """Return the backbone checkpoint path, downloading it when needed."""
    backbone = config.get("backbone", {"type": "base"})
    kind = backbone.get("type", "base")
    if kind == "base":
        return None
    if kind == "self":
        path = Path(weights_dir) / backbone.get("file", "model.safetensors")
        if not path.exists():
            raise ValueError(f"Backbone file not found: {path}")
        return path
    if kind == "bridge":
        repo = backbone.get("repo", BRIDGE_REPO)
        file = backbone["file"]
        local = Path(weights_dir) / file
        if not local.exists():
            from huggingface_hub import hf_hub_download

            local = Path(hf_hub_download(repo, file))
        if local.name.endswith(".index.json"):
            # Sharded checkpoint: make sure every referenced shard is present.
            from huggingface_hub import hf_hub_download

            index = json.loads(local.read_text())
            parent = str(Path(file).parent)
            for shard in sorted(set(index["weight_map"].values())):
                if not (local.parent / shard).exists():
                    hf_hub_download(repo, shard if parent == "." else f"{parent}/{shard}")
        return local
    if kind == "path":
        path = config.get("backbone_path")
        if not path:
            raise ValueError(
                "This weight package needs an external backbone (e.g. an ADV / rCM "
                "four-step conversion). Pass --backbone <converted.safetensors>; "
                "see the README for the download and conversion steps."
            )
        path = Path(str(path))
        if not path.exists():
            raise ValueError(f"Backbone checkpoint not found: {path}")
        return path
    raise ValueError(f"Unknown backbone type: {kind!r}")
