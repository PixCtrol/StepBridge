"""Weight loading for StepBridge inference.

Two checkpoint families exist for the released weights, and both map onto the
diffusers ``WanTransformer3DModel`` namespace:

* original-Wan key names (``blocks.0.cross_attn.k.weight``) — used by the DMD
  bridge models and the converted ADV / rCM four-step backbones;
* diffusers key names, optionally with a ``transformer.`` prefix — used by the
  DMD2 bridge.

The LoRA adapters (``blocks.N.attn1.to_q.lora_A.weight`` / ``lora_B.weight``)
are already in the diffusers namespace and fuse with scale = alpha / rank.

Checkpoints above the Hub's 50 GB per-file limit ship as transformers-style
shards (``model-0000X-of-0000Y.safetensors`` plus a
``model.safetensors.index.json`` weight map); pass the index file anywhere a
single checkpoint path is accepted.
"""

import json
from pathlib import Path
from typing import Any, Mapping

import torch
from safetensors.torch import load_file

# Rename table original-Wan -> diffusers (order matters for the norm swap).
RENAME_MAPPING = [
    ("time_embedding.0", "condition_embedder.time_embedder.linear_1"),
    ("time_embedding.2", "condition_embedder.time_embedder.linear_2"),
    ("text_embedding.0", "condition_embedder.text_embedder.linear_1"),
    ("text_embedding.2", "condition_embedder.text_embedder.linear_2"),
    ("time_projection.1", "condition_embedder.time_proj"),
    ("head.modulation", "scale_shift_table"),
    ("head.head", "proj_out"),
    ("modulation", "scale_shift_table"),
    ("ffn.0", "ffn.net.0.proj"),
    ("ffn.2", "ffn.net.2"),
    # swap norm names: norm1, norm3, norm2 -> norm1, norm2, norm3
    ("norm2", "norm__placeholder"),
    ("norm3", "norm2"),
    ("norm__placeholder", "norm3"),
    # attention parts
    ("self_attn.q", "attn1.to_q"),
    ("self_attn.k", "attn1.to_k"),
    ("self_attn.v", "attn1.to_v"),
    ("self_attn.o", "attn1.to_out.0"),
    ("self_attn.norm_q", "attn1.norm_q"),
    ("self_attn.norm_k", "attn1.norm_k"),
    ("cross_attn.q", "attn2.to_q"),
    ("cross_attn.k", "attn2.to_k"),
    ("cross_attn.v", "attn2.to_v"),
    ("cross_attn.o", "attn2.to_out.0"),
    ("cross_attn.norm_q", "attn2.norm_q"),
    ("cross_attn.norm_k", "attn2.norm_k"),
]


def rename_original_wan_key(key: str) -> str:
    """Map one checkpoint key to the diffusers namespace (no prefix)."""
    for prefix in ["model.", "module.", "transformer."]:
        if key.startswith(prefix):
            key = key[len(prefix):]
            break
    for old, new in RENAME_MAPPING:
        if old in key:
            key = key.replace(old, new)
    return key


def convert_backbone_state_dict(state: Mapping[str, Any]) -> dict:
    """Rename a full-weight backbone checkpoint into the diffusers namespace.

    Checkpoints already in the diffusers namespace (the DMD2 bridge, carrying
    ``transformer.`` prefixes and ``attn1``/``attn2`` module names) pass
    through unchanged apart from prefix stripping; original-Wan checkpoints
    are renamed with the table above.
    """
    stripped = {}
    for key, value in state.items():
        for prefix in ("model.", "module.", "transformer."):
            if key.startswith(prefix):
                key = key[len(prefix):]
                break
        stripped[key] = value
    if any(k.startswith("blocks.") and ".attn1." in k for k in stripped):
        return stripped
    return {rename_original_wan_key(k): v for k, v in stripped.items()}


def load_state_dict_file(path):
    """Load a .safetensors or .pt/.pth/.ckpt tensor dict on CPU.

    A ``*.safetensors.index.json`` weight map loads every referenced shard
    from the same directory and merges them.
    """
    path = Path(path)
    if path.name.endswith(".index.json"):
        index = json.loads(path.read_text())
        weight_map = index.get("weight_map")
        if not weight_map:
            raise ValueError(f"{path} is not a safetensors index (no weight_map)")
        state = {}
        for shard in sorted(set(weight_map.values())):
            state.update(load_file(str(path.parent / shard), device="cpu"))
        missing = [k for k, shard in weight_map.items() if k not in state]
        if missing:
            raise ValueError(f"Shards of {path} miss {len(missing)} tensors, e.g. {missing[:6]}")
        return state
    if path.suffix in (".pt", ".pth", ".ckpt"):
        state = torch.load(path, map_location="cpu", weights_only=True)
        # Unwrap common containers, e.g. {'generator': state_dict}.
        for key in ("generator", "state_dict", "model", "module", "net"):
            if isinstance(state, dict) and key in state and isinstance(state[key], dict):
                state = state[key]
                break
        if not isinstance(state, dict):
            raise ValueError(f"{path} does not contain a tensor state dict")
        return {k: v for k, v in state.items() if isinstance(v, torch.Tensor)}
    return load_file(str(path), device="cpu")


def load_backbone(transformer: torch.nn.Module, path) -> None:
    """Load a full-weight backbone into a diffusers WanTransformer3DModel.

    Accepts original-Wan or diffusers key names, and checkpoints holding full
    weights (not LoRA adapters). Raises on any missing or unexpected parameter
    so a wrong backbone can never silently degrade into the base model.
    """
    state = convert_backbone_state_dict(load_state_dict_file(path))
    state = {k: (v.unsqueeze(0) if v.ndim == 0 else v) for k, v in state.items()}
    info = transformer.load_state_dict(state, strict=True)
    if info.missing_keys or info.unexpected_keys:
        raise ValueError(
            f"Backbone {path} does not cover the transformer: "
            f"missing={info.missing_keys[:6]} unexpected={info.unexpected_keys[:6]}"
        )


def fuse_lora(
    transformer: torch.nn.Module,
    lora_path,
    *,
    rank: int = 256,
    alpha: float = 256.0,
) -> int:
    """Fuse an exported LoRA adapter into the transformer in-place.

    The adapter file holds ``<module>.lora_A.weight`` / ``<module>.lora_B.weight``
    pairs; the fused update is ``W += (alpha / rank) * B @ A`` computed in
    float32 and cast back to the parameter dtype. Returns the number of fused
    modules. Any tensor that fails to find its target raises immediately.
    """
    state = load_state_dict_file(lora_path)
    pairs = {}
    extras = {}
    for key, value in state.items():
        if ".lora_A" in key:
            prefix, suffix = key.split(".lora_A", 1)
            b_key = prefix + ".lora_B" + suffix
            if b_key not in state:
                raise ValueError(f"Missing B tensor for {key}")
            pairs[prefix] = (value, state[b_key])
        elif ".lora_B" not in key:
            extras[key] = value

    params = dict(transformer.named_parameters())
    fused = 0
    for prefix, (a, b) in pairs.items():
        target = prefix + ".weight"
        if target not in params:
            raise ValueError(f"LoRA target {target} not found in the transformer")
        if a.ndim != 2 or b.ndim != 2 or b.shape[1] != a.shape[0]:
            raise ValueError(f"Invalid adapter shape at {prefix}")
        param = params[target]
        delta = b.float() @ a.float()
        if delta.shape != param.shape:
            raise ValueError(f"Shape mismatch at {prefix}: {delta.shape} vs {param.shape}")
        param.data = (param.float() + (alpha / rank) * delta).to(param.dtype)
        fused += 1
    for key, value in extras.items():
        target = key if key in params else None
        if target is None:
            raise ValueError(f"Unsupported adapter tensor: {key}")
        params[target].data = value.to(params[target].dtype)
    return fused
