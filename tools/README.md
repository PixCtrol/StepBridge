# Tools

Standalone utilities around the released weights. Nothing here is imported
by the library.

| Script | What it does |
| :-- | :-- |
| `convert_backbone.py` | converts the official ADV (`model.pt`, `--format adv`) and rCM (`rCM_Wan2.1_T2V_1.3B_480p.pt`, `--format rcm`) four-step checkpoints into backbone safetensors the inference pipeline can fuse the ADV / rCM students onto |
| `compare_with_training.py` | verification harness: samples one video with the StepBridge pipeline and bit-compares the latents against the training repo's `sample.pt` |

The banner and wordmark builders live in `assets/scripts/`, next to the
fonts they need, so the art can be regenerated from a clean checkout:

```bash
python assets/scripts/make_banner.py     # banner-glow.png
python assets/scripts/make_type_svg.py   # wordmark / subtitle SVGs
python assets/scripts/make_lockup.py     # one-line lockup
```
