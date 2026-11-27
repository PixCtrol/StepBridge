# Data

Datasets, prompt lists and the latent cache.

| Planned | What it holds |
| :-- | :-- |
| `prompts.py` | the fixed prompt set used by every table |
| `latents.py` | noise and latent caching, keyed by prompt and seed |
| `video.py` | frame loading, resizing and the 81-frame / 480x832 convention |

Evaluation uses fixed prompts and seeds, so the latent cache is what keeps runs comparable across machines.

---

**Status.** The directory is a placeholder: the code is being prepared for
release. See the [repository README](../../README.md) for the method, the results
and the [project page](https://visualgenmi.github.io/StepBridge-Page/).
