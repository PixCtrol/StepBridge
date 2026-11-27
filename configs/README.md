# Configs

One directory per experiment: model size, teacher, reference, loss weights.

| Planned | What it holds |
| :-- | :-- |
| `smd_1.3b.yaml` | two-step SMD student, the setup behind the +2.15 headline |
| `dmd_1.3b.yaml` / `dmd2_1.3b.yaml` | the two distribution-matching students |
| `adv_1.3b.yaml` / `rcm_1.3b.yaml` | the two extra baselines from the appendix |
| `smd_14b.yaml` | the 14B run that recovers 94.3 % of its four-step gap |

Every config names its `teacher`, its `reference` (the frozen four-step generator) and the coordination block (`lambda_eff`, `beta_s`, `eps`), so a run can be reproduced from the file alone.

---

**Status.** The directory is a placeholder: the code is being prepared for
release. See the [repository README](../README.md) for the method, the results
and the [project page](https://visualgenmi.github.io/StepBridge-Page/).
