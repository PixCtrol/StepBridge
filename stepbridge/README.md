# Package

The importable inference library. Nothing here is required at sampling time
beyond the student itself — the pipeline is a thin re-implementation of the
sampling path used by the training code, on top of diffusers'
`WanTransformer3DModel` + `AutoencoderKLWan` + `UMT5EncoderModel`.

| Module | What it holds |
| :-- | :-- |
| `pipeline.py` | `WanPipeline`: base-model assembly, backbone replacement, LoRA fusion, prompt encoding, VAE decode, video saving; the original-Wan sinusoidal override for the bridge models |
| `schedule.py` | the rectified-flow sigma grid and the two samplers: CFG-free Euler (students) and renoise (DMD bridges) |
| `weights.py` | original-Wan ↔ diffusers key conversion, strict backbone loading, fp32 LoRA fusion |
| `config.py` | `stepbridge_config.json` resolution: backbone type (`base` / `self` / `bridge` / `path`), sampler defaults, raw training-export compatibility |

The training-side modules (models, distill objectives, data plumbing) land
with the training release; see the [repository README](../README.md) for the
method and the results.
