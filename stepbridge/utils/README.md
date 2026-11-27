# Utilities

Shared helpers with no dependency on the method itself.

| Planned | What it holds |
| :-- | :-- |
| `sampling.py` | Euler and the two-step schedule |
| `distributed.py` | FSDP / process-group helpers |
| `logging.py` | metric logging and checkpoint bookkeeping |
| `seed.py` | deterministic seeding for the reported seeds |

Anything here should be usable without importing the distillation code.

---

**Status.** The directory is a placeholder: the code is being prepared for
release. See the [repository README](../../README.md) for the method, the results
and the [project page](https://visualgenmi.github.io/StepBridge-Page/).
