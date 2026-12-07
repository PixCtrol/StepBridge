# Scripts

Thin command-line entry points. All real logic lives in `stepbridge/`.

| Planned | What it holds |
| :-- | :-- |
| `train.py` | distill a student from a config |
| `infer.py` | sample at 2 NFE with the deployed student |
| `prepare_latents.py` | build the latent cache the teacher queries |

Scoring is done with the public [VBench](https://github.com/Vchitect/VBench) pipeline as-is; no evaluation code ships here.

Kept deliberately thin, so the documented command in `examples/` is the same code path a user runs after cloning.

---

**Status.** The directory is a placeholder: the code is being prepared for
release. See the [repository README](../README.md) for the method, the results
and the [project page](https://pixctrol.github.io/StepBridge-Page/).
