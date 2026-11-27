# Distillation

The three pieces that make up the method.

| Planned | What it holds |
| :-- | :-- |
| `opd.py` | interval-averaged on-policy distillation along Pivot proxy trajectories |
| `anchor.py` | anchored endpoint matching against the frozen reference generator |
| `coordination.py` | norm controller and asymmetric projection |

`g_total = g_O + lambda_eff * g~_D` is assembled here. The OPD direction is never modified; only the component of the auxiliary gradient that opposes it is removed.

---

**Status.** The directory is a placeholder: the code is being prepared for
release. See the [repository README](../../README.md) for the method, the results
and the [project page](https://visualgenmi.github.io/StepBridge-Page/).
