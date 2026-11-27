# Models

Network definitions and wrappers.

| Planned | What it holds |
| :-- | :-- |
| `dit.py` | the student / teacher transformer wrapper |
| `pivot.py` | the training-only residual proxy that exposes intra-interval states |
| `estimators.py` | the auxiliary flow estimators behind the DMD pseudo-gradient |
| `lora.py` | optional low-rank adapters, if a setup needs them |

`pivot.py` and `estimators.py` are training-only: neither survives into a released checkpoint.

---

**Status.** The directory is a placeholder: the code is being prepared for
release. See the [repository README](../../README.md) for the method, the results
and the [project page](https://visualgenmi.github.io/StepBridge-Page/).
