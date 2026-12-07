#!/usr/bin/env python
"""StepBridge inference: two-step LoRA students and four-step bridge models.

Examples
--------
# Two-step student (downloads the weights + Wan2.1 base automatically):
python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model smd-wan2.1-1.3b-2step \
    --prompt "A red kite flying over a green field." --output out.mp4

# Four-step DMD bridge (renoise sampler, picked up from its config):
python infer.py --weights VisualGenMi/StepBridge-4step-bridge --model dmd-wan2.1-1.3b-4step \
    --prompt "A red kite flying over a green field." --output out.mp4

# Local packages (e.g. the ADV / rCM students with a converted backbone):
python infer.py --weights ./adv-wan2.1-1.3b-2step --backbone ./adv_generator_4step_bf16.safetensors \
    --base-model ./Wan2.1-T2V-1.3B-Diffusers --prompt "..." --output out.mp4
"""

import argparse
import json
from pathlib import Path

import torch

from stepbridge import WanPipeline, load_config, resolve_backbone, resolve_weights_dir, save_video
from stepbridge.pipeline import enable_official_sinusoidal


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--weights", required=True, help="Local weight package dir or HuggingFace repo id")
    p.add_argument("--model", help="Sub-directory / weight name inside --weights (for repos and multi-model dirs)")
    p.add_argument("--backbone", help="Override the backbone checkpoint (ADV / rCM conversions, local copies)")
    p.add_argument("--base-model", help="Wan2.1 base model dir or HF id; defaults to the package config")
    p.add_argument("--prompt", help="Text prompt; runs one video")
    p.add_argument("--prompt-file", type=Path, help="Txt file with one prompt per line")
    p.add_argument("--output", type=Path, required=True, help="Output mp4 (single prompt) or directory (prompt file)")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--steps", type=int, help="Override the sampler step count from the config")
    p.add_argument("--shift", type=float, help="Override the schedule shift")
    p.add_argument("--sampler", choices=("euler", "renoise"), help="Override the sampler type")
    p.add_argument("--height", type=int, help="Video height (default from the package config)")
    p.add_argument("--width", type=int, help="Video width")
    p.add_argument("--num-frames", type=int, help="Number of output frames")
    p.add_argument("--skip-existing", action="store_true", help="Prompt-file mode: skip mp4s that already exist")
    return p.parse_args()


def load_prompts(args) -> list[str]:
    if args.prompt and args.prompt_file:
        raise SystemExit("--prompt and --prompt-file are mutually exclusive")
    if args.prompt_file:
        prompts = [line.strip() for line in args.prompt_file.read_text().splitlines() if line.strip()]
        if not prompts:
            raise SystemExit(f"No prompts found in {args.prompt_file}")
        return prompts
    return [args.prompt or "A red kite flying over a green field."]


def main():
    args = parse_args()
    weights_dir = resolve_weights_dir(args.weights, args.model)
    config = load_config(weights_dir, backbone_override=args.backbone)
    backbone = resolve_backbone(config, weights_dir)
    base_model = args.base_model or config["base_model"]

    sampler_cfg = dict(config["sampler"])
    if args.steps is not None:
        sampler_cfg["steps"] = args.steps
    if args.shift is not None:
        sampler_cfg["shift"] = args.shift
    if args.sampler is not None:
        sampler_cfg["type"] = args.sampler

    input_shape = list(config["input_shape"])  # [C, T, H, W] in latent units
    if args.height or args.width or args.num_frames:
        if args.height:
            input_shape[2] = args.height // 8
        if args.width:
            input_shape[3] = args.width // 8
        if args.num_frames:
            input_shape[1] = (args.num_frames - 1) // 4 + 1

    prompts = load_prompts(args)
    print(f"[stepbridge] weights={weights_dir}")
    print(f"[stepbridge] base={base_model} backbone={backbone or 'base model'}")
    print(f"[stepbridge] sampler={sampler_cfg['type']} steps={sampler_cfg['steps']} "
          f"shift={sampler_cfg['shift']} shape={input_shape}")

    pipe = WanPipeline(base_model, dtype=torch.bfloat16)
    if backbone is not None:
        pipe.apply_backbone(backbone, official_sinusoidal=config["official_sinusoidal"])
    elif config["official_sinusoidal"]:
        enable_official_sinusoidal(pipe.transformer)
    lora = config.get("lora")
    if lora:
        lora_path = Path(weights_dir) / lora["file"]
        fused = pipe.apply_lora(lora_path, rank=lora["rank"], alpha=lora["alpha"])
        print(f"[stepbridge] fused LoRA {lora_path.name} into {fused} modules")
    pipe.to_device()

    multiple = len(prompts) > 1
    for index, prompt in enumerate(prompts):
        target = args.output / f"{index:06d}.mp4" if multiple else args.output
        if multiple and args.skip_existing and target.exists():
            print(f"[{index + 1}/{len(prompts)}] skip existing: {target}", flush=True)
            continue
        video = pipe.sample(
            prompt,
            steps=sampler_cfg["steps"],
            shift=sampler_cfg["shift"],
            final_step_size_scale=sampler_cfg["final_step_size_scale"],
            sampler=sampler_cfg["type"],
            seed=args.seed,
            input_shape=input_shape,
        )
        save_video(video, target, fps=int(config.get("fps", 16)))
        print(f"[{index + 1}/{len(prompts)}] saved: {target}", flush=True)

    if multiple:
        (args.output / "run_config.json").write_text(json.dumps(config, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
