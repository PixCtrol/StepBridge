#!/usr/bin/env python
"""Convert the official ADV / rCM four-step checkpoints into StepBridge
backbone files (plain safetensors in the original-Wan key namespace).

Sources
-------
* ADV (Adaptive-Video-Distillation): ``model.pt`` holding
  ``{"generator": sd, "critic": sd}`` where every generator key carries a
  ``model.`` prefix on the original-Wan layout.
* rCM (NVlabs): ``rCM_Wan2.1_T2V_1.3B_480p.pt``, a flat dict of ``net.*`` keys
  (original-Wan layout) plus four ``net.accum_*`` training counters, with the
  patch embedding stored as a Linear weight instead of a Conv3d one.

Usage
-----
    python tools/convert_backbone.py --format adv \
        --src model.pt --out adv_generator_4step_bf16.safetensors
    python tools/convert_backbone.py --format rcm \
        --src rCM_Wan2.1_T2V_1.3B_480p.pt --out rcm_wan2.1_1.3b_4step_bf16.safetensors
"""

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import torch
from safetensors.torch import save_file

PATCH_KEY = "patch_embedding.weight"
PATCH_CONV_SHAPE = (1536, 16, 1, 2, 2)


def convert_adv(state: dict) -> dict:
    if "generator" not in state:
        raise ValueError("ADV checkpoint must contain a 'generator' state dict")
    gen = state["generator"]
    prefixed = [k for k in gen if k.startswith("model.")]
    if len(prefixed) != len(gen):
        raise ValueError(f"Some generator keys lack the 'model.' prefix: {[k for k in gen if not k.startswith('model.')][:5]}")
    return {k[len("model."):]: v for k, v in gen.items()}


def convert_rcm(state: dict) -> dict:
    missing = [k for k in state if not k.startswith("net.")]
    if missing:
        raise ValueError(f"Some keys lack the 'net.' prefix: {missing[:5]}")
    sd = {k[len("net."):]: v for k, v in state.items() if ".accum_" not in k}
    w = sd.get(PATCH_KEY)
    if w is None:
        raise ValueError(f"Missing {PATCH_KEY}")
    if w.ndim == 2 and w.shape[0] == PATCH_CONV_SHAPE[0] and w.shape[1] == PATCH_CONV_SHAPE[1] * PATCH_CONV_SHAPE[2] * PATCH_CONV_SHAPE[3] * PATCH_CONV_SHAPE[4]:
        sd[PATCH_KEY] = w.reshape(PATCH_CONV_SHAPE)
    elif tuple(w.shape) != PATCH_CONV_SHAPE:
        raise ValueError(f"Unexpected {PATCH_KEY} shape {tuple(w.shape)}")
    return sd


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--format", required=True, choices=("adv", "rcm"))
    p.add_argument("--src", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--dtype", choices=("bf16", "fp32", "keep"), default="bf16")
    args = p.parse_args()

    src, out = Path(args.src), Path(args.out)
    if not src.is_file():
        raise SystemExit(f"source not found: {src}")
    blob = torch.load(src, map_location="cpu", weights_only=True)
    sd = convert_adv(blob) if args.format == "adv" else convert_rcm(blob)

    for probe in (PATCH_KEY, "head.head.weight", "blocks.0.self_attn.q.weight", "blocks.0.modulation"):
        if probe not in sd:
            raise SystemExit(f"expected original-Wan key missing after conversion: {probe}")

    target = {"bf16": torch.bfloat16, "fp32": torch.float32, "keep": None}[args.dtype]
    sd = {k: (v.to(target) if target is not None and v.is_floating_point() else v).contiguous() for k, v in sd.items()}

    out.parent.mkdir(parents=True, exist_ok=True)
    save_file(sd, str(out), metadata={
        "source": str(src),
        "source_format": args.format,
        "converted_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dtype": args.dtype,
    })
    (out.parent / (out.name + ".json")).write_text(json.dumps({
        "source": str(src), "output": str(out), "format": args.format,
        "dtype": args.dtype, "num_tensors": len(sd),
    }, indent=2))
    print(f"[ok] {len(sd)} tensors -> {out}")


if __name__ == "__main__":
    main()
