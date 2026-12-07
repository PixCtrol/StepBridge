# Examples

Copy-paste commands against the released weights. All examples assume

```bash
pip install -r requirements.txt
```

and produce 81-frame 480×832 videos at 16 fps. `--weights` accepts either a
HuggingFace repo id or a local directory holding the same layout.

## Two-step students — [VisualGenMi/StepBridge-2step-LoRA](https://huggingface.co/VisualGenMi/StepBridge-2step-LoRA)

```bash
# SMD student on Wan2.1-1.3B — fuses onto the plain base model:
python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model smd-wan2.1-1.3b-2step \
    --prompt "A red kite flying over a green field." --output smd.mp4

# SMD student on Wan2.1-14B:
python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model smd-wan2.1-14b-2step \
    --prompt "A red kite flying over a green field." --output smd14.mp4

# DMD / DMD2 students — the matching bridge backbone is downloaded automatically:
python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model dmd-wan2.1-1.3b-2step \
    --prompt "A red kite flying over a green field." --output dmd.mp4

python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model dmd2-wan2.1-1.3b-2step \
    --prompt "A red kite flying over a green field." --output dmd2.mp4
```

The ADV / rCM students need the official four-step checkpoints from their
authors, converted once with `tools/convert_backbone.py`:

```bash
# ADV: download model.pt from https://huggingface.co/adaptive-video-distillation/ADV
python tools/convert_backbone.py --format adv --src model.pt --out adv_generator_4step_bf16.safetensors
python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model adv-wan2.1-1.3b-2step \
    --backbone ./adv_generator_4step_bf16.safetensors \
    --prompt "A red kite flying over a green field." --output adv.mp4

# rCM: download rCM_Wan2.1_T2V_1.3B_480p.pt from https://huggingface.co/worstcoder/Wan
python tools/convert_backbone.py --format rcm --src rCM_Wan2.1_T2V_1.3B_480p.pt --out rcm_wan2.1_1.3b_4step_bf16.safetensors
python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model rcm-wan2.1-1.3b-2step \
    --backbone ./rcm_wan2.1_1.3b_4step_bf16.safetensors \
    --prompt "A red kite flying over a green field." --output rcm.mp4
```

## Four-step bridges — [VisualGenMi/StepBridge-4step-bridge](https://huggingface.co/VisualGenMi/StepBridge-4step-bridge)

```bash
# DMD bridge — renoise sampler, picked up from its config:
python infer.py --weights VisualGenMi/StepBridge-4step-bridge --model dmd-wan2.1-1.3b-4step \
    --prompt "A red kite flying over a green field." --output bridge_dmd.mp4

# DMD2 bridge — plain Euler:
python infer.py --weights VisualGenMi/StepBridge-4step-bridge --model dmd2-wan2.1-1.3b-4step \
    --prompt "A red kite flying over a green field." --output bridge_dmd2.mp4
```

## Batch prompts

```bash
python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model smd-wan2.1-1.3b-2step \
    --prompt-file prompts.txt --output videos/ --skip-existing
```

Each line of `prompts.txt` produces `videos/{index:06d}.mp4`; a
`run_config.json` records the resolved sampler settings alongside.
