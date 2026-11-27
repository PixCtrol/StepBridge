# Package

The importable library. Nothing here is required at inference beyond the student itself.

| Planned | What it holds |
| :-- | :-- |
| `models/` | DiT wrappers and the training-only Pivot decoder |
| `distill/` | the three supervision pieces: OPD, endpoint matching, coordination |
| `data/` | dataset plumbing and the latent cache |
| `utils/` | samplers, logging, distributed helpers |

The split follows the paper: one directory per claim, so a reader can jump from a section of the method to the code that implements it.

---

**Status.** The directory is a placeholder: the code is being prepared for
release. See the [repository README](../README.md) for the method, the results
and the [project page](https://visualgenmi.github.io/StepBridge-Page/).
