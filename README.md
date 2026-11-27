<div align="center">

<img src="https://visualgenmi.github.io/StepBridge-Page/assets/og.png" alt="StepBridge" width="860">

<br>

# StepBridge

**Unifying Trajectory and Distribution Supervision for Efficient Two-Step Diffusion Generation**

[![Project page](https://img.shields.io/badge/project%20page-visualgenmi.github.io-2f7d4f?style=flat-square&logo=githubpages&logoColor=white)](https://visualgenmi.github.io/StepBridge-Page/)
[![Paper](https://img.shields.io/badge/paper-coming%20soon-9aa4b8?style=flat-square&logo=adobeacrobatreader&logoColor=white)](#status)
[![Code](https://img.shields.io/badge/code-in%20preparation-c98a3f?style=flat-square&logo=python&logoColor=white)](#status)
[![NFE](https://img.shields.io/badge/inference-2%20NFE-2b6cb0?style=flat-square)](#efficiency)

</div>

---

StepBridge improves any few-step video diffusion student by pairing **on-policy
trajectory distillation** with a frozen higher-step **endpoint anchor**, and by
coordinating the two gradients so they stop fighting. Nothing changes at
inference: the deployed model is the same two-step sampler, with no auxiliary
heads and no extra evaluations.

Two-step video distillation has two useful teachers and no way to keep both
happy. A multi-step teacher knows *how* to move, but it is queried off-policy,
along a path the student never walks. A pre-distilled few-step generator knows
*where* to land, but says nothing about the trajectory. StepBridge combines
them, then resolves the conflict between them.

## Method

**1 · Interval-averaged on-policy distillation (OPD).**
A training-only boundary-preserving Pivot path exposes intermediate states inside
each coarse Euler interval, so the teacher can be queried at states the student
actually reaches. The student matches the teacher's **mean velocity over the
window**, `v̄ = (x̂(α+w) − x̂(α)) / (wΔσ)`, rather than an instantaneous slope. As
`w → 0` this recovers point-wise velocity supervision.

**2 · Anchored endpoint matching (DMD).**
The frozen four-step generator supplies reference samples; a second estimator
tracks the student's own endpoint distribution. Their denoised-prediction gap
becomes the pseudo-gradient at the student's output, so the student is anchored
to *where* the reference lands rather than to any per-step target.

**3 · Gradient coordination.**
A norm controller sets the effective DMD weight, and asymmetric projection
removes only the component of the auxiliary gradient that opposes OPD:

```
g̃_D     = g_D − βs · min(0, g_Oᵀ g_D) / (‖g_O‖² + ε) · g_O
g_total  = g_O + λ_eff · g̃_D
```

The OPD direction is never modified; only the auxiliary signal is trimmed, and
only where it points backwards. At the measured probe the two gradients sit
**107.3°** apart, which is why a plain sum of objectives actively degrades the
student instead of helping it.

## Results

VBench Total, two-step sampling, five seeds. All numbers are the student's own
score before and after StepBridge — the inference budget does not change.

| Student | Two-step | + StepBridge | Δ |
| --- | --- | --- | --- |
| SMD | 81.02 | **83.17** | +2.15 |
| DMD | 82.74 | **83.78** | +1.04 |
| DMD2 | 83.13 | **83.31** | +0.18 |
| ADV | 80.44 | **81.22** | +0.78 |
| rCM | 83.51 | **84.19** | +0.68 |

Two-step DMD + StepBridge reaches 83.78, above its own **four-step** reference at
83.72, and SMD recovers roughly two-thirds of the gap to its four-step student.

### Efficiency

| | Value |
| --- | --- |
| DiT evaluations | 2 |
| Latency per video | 1.84 s |
| Peak memory | 18.4 GB |
| Speed-up over the 50-step teacher | ×51 (95.0 s → 1.84 s) |
| Auxiliary modules at inference | 0 |

## Status

Code, configuration files and checkpoints are being prepared for release. Until
then the project page carries the full method, figures, tables and 15 side-by-side
video comparisons:

**<https://visualgenmi.github.io/StepBridge-Page/>**

## Citation

```bibtex
@misc{song2026stepbridge,
  title        = {Unifying Trajectory and Distribution Supervision for Efficient Two-Step Diffusion Generation},
  author       = {Song, Zhijun and Liu, Yinbo and Zhang, Peng and Zhou, Yang and Wang, Fei and Zhou, Daiguo and Luan, Jian},
  year         = {2027},
  howpublished = {\url{https://visualgenmi.github.io/StepBridge-Page/}}
}
```

## Contact

**MiLM Plus, Xiaomi Inc.** &middot; **School of Computer Science, Wuhan University**

For questions about the method or the released code, please open an issue in this
repository.
