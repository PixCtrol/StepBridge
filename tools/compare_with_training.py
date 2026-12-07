#!/usr/bin/env python
"""Compare StepBridge inference against the training repo's inference output.

Samples one video with the StepBridge pipeline for a fixed prompt/seed and
compares the latent and decoded video against the training repo's
``sample.pt`` saved by its ``infer.py`` (same weights, prompt, seed).
"""

import argparse
import json
from pathlib import Path

import torch

from stepbridge import WanPipeline, load_config, resolve_backbone, resolve_weights_dir
from stepbridge.schedule import SAMPLERS, sigma_knots


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--weights", required=True, help="Local weight package dir (lora_export or StepBridge dir) or a HuggingFace repo id")
    p.add_argument("--model", default=None, help="Weight name inside a multi-model repo (with --weights <repo id>)")
    p.add_argument("--base-model", required=True)
    p.add_argument("--backbone", default=None)
    p.add_argument("--reference", required=True, type=Path, help="Training-repo sample_<i>/sample.pt")
    p.add_argument("--prompt", default="A red kite flying over a green field.")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--output", type=Path, required=True)
    args = p.parse_args()

    weights_dir = resolve_weights_dir(args.weights, args.model)
    config = load_config(weights_dir, backbone_override=args.backbone)
    backbone = resolve_backbone(config, weights_dir)
    sampler_cfg = config["sampler"]

    pipe = WanPipeline(args.base_model, dtype=torch.bfloat16)
    if backbone is not None:
        pipe.apply_backbone(backbone, official_sinusoidal=config["official_sinusoidal"])
    lora = config.get("lora")
    if lora:
        fused = pipe.apply_lora(Path(weights_dir) / lora["file"], rank=lora["rank"], alpha=lora["alpha"])
        print(f"fused {fused} modules")
    pipe.to_device()

    condition = pipe.encode_prompt(args.prompt)
    gen = torch.Generator(device=pipe.device).manual_seed(args.seed)
    noise = torch.randn(1, *config["input_shape"], generator=gen, device=pipe.device, dtype=pipe.dtype)
    knots = sigma_knots(sampler_cfg["steps"], sampler_cfg["shift"], sampler_cfg["final_step_size_scale"])
    latents = SAMPLERS[sampler_cfg["type"]](pipe.transformer, noise, knots, condition, gen)
    video = pipe.decode(latents)

    ref = torch.load(args.reference, map_location="cpu", weights_only=True)
    ref_latent = ref["latent"]
    ref_decoded = ref["decoded"]
    if isinstance(ref_decoded, dict):
        ref_decoded = next(iter(ref_decoded.values()))

    ours_lat = latents.float().cpu()
    ref_lat = ref_latent.float().cpu()
    lat_diff = (ours_lat - ref_lat).abs()
    lat_ref_rms = ref_lat.square().mean().sqrt().item()
    report = {
        "weights": str(weights_dir),
        "backbone": str(backbone),
        "sampler": sampler_cfg,
        "knots": knots,
        "latent_shape": list(ours_lat.shape),
        "ref_latent_shape": list(ref_lat.shape),
        "latent_max_abs_diff": lat_diff.max().item(),
        "latent_mean_abs_diff": lat_diff.mean().item(),
        "latent_rel_rms_diff": (lat_diff.square().mean().sqrt() / max(lat_ref_rms, 1e-12)).item(),
        "ours_latent_rms": ours_lat.square().mean().sqrt().item(),
        "ref_latent_rms": lat_ref_rms,
    }
    if ref_decoded.shape == video.cpu().shape:
        vid_diff = (video.float().cpu() - ref_decoded.float().cpu()).abs()
        report["video_max_abs_diff"] = vid_diff.max().item()
        report["video_mean_abs_diff"] = vid_diff.mean().item()

    args.output.mkdir(parents=True, exist_ok=True)
    torch.save({"latent": ours_lat, "video": video.float().cpu()}, args.output / "stepbridge_sample.pt")
    (args.output / "compare_report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
