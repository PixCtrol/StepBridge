<div align="center">

<!-- clicking the mark opens the project page -->
<a href="https://visualgenmi.github.io/StepBridge-Page/">
  <img src="https://visualgenmi.github.io/StepBridge-Page/docs/logo-animated.svg" width="120" height="120" alt="StepBridge">
</a>

<h1>StepBridge</h1>

**Unifying Trajectory and Distribution Supervision<br>for Efficient Two-Step Diffusion Generation**

<p>
  <a href="https://visualgenmi.github.io/StepBridge-Page/"><img src="https://img.shields.io/badge/PROJECT%20PAGE-Open-2f7d4f?style=for-the-badge&labelColor=0a0f1c&logo=githubpages&logoColor=white" alt="Project page"></a>
  <a href="#status"><img src="https://img.shields.io/badge/CODE-Coming%20soon-c98a3f?style=for-the-badge&labelColor=0a0f1c&logo=python&logoColor=white" alt="Code status"></a>
</p>

<p>
  <img src="https://img.shields.io/badge/inference-2%20NFE-2b6cb0?style=flat-square" alt="2 NFE">
  <img src="https://img.shields.io/badge/latency-1.84%20s%2Fvideo-285FA6?style=flat-square" alt="1.84 s per video">
  <img src="https://img.shields.io/badge/auxiliary%20modules-0-4a4a8f?style=flat-square" alt="Zero auxiliary modules">
  <img src="https://img.shields.io/badge/backbones-1.3B%20%C2%B7%2014B-6A63A8?style=flat-square" alt="1.3B and 14B">
</p>

<p><i>Two-step video distillation that keeps the trajectory in sight.<br>
Adds nothing at inference — the deployed student is still a plain 2-NFE sampler.</i></p>

</div>

<br>

<p align="center">
  <a href="https://visualgenmi.github.io/StepBridge-Page/">
    <img src="https://visualgenmi.github.io/StepBridge-Page/docs/hero.webp" width="100%" alt="StepBridge project page">
  </a>
</p>

---

## Table of contents

- **Overview** — [The problem](#the-problem) · [The idea](#the-idea) · [How it works](#how-it-works) · [Pipeline](#pipeline)
- **Numbers** — [Results](#results) · [Efficiency](#efficiency)
- **Project** — [Status](#status) · [Citation](#citation) · [Contact](#contact)

---

## The problem

Compressing video generation into two steps leaves a student with almost no room
to recover from error. Two kinds of teachers exist, and each has one half of what
the student needs.

<table width="100%">
<tr>
<td width="50%" valign="top">

### ⚠️ Multi-step teacher
Knows *how* to move, but is queried off-policy — along a path the student never
walks, at states the student never visits. The supervision therefore describes
a trajectory that is not the one being deployed.

</td>
<td width="50%" valign="top">

### ⚠️ Pre-distilled few-step generator
Knows *where* to land, but says nothing about the route. Matching its output
distribution gives no per-step guidance, and its own failures get copied over.

</td>
</tr>
</table>

The natural move — add both losses — actively hurts. At the measured probe the
two gradients point **107.3° apart**, so the auxiliary term drags the update
against the trajectory it is supposed to follow: a plain sum drops the VBench
Total of the SMD student from 82.40 (anchor alone) to **81.04**.

---

## The idea

Keep both signals, but **let the trajectory objective own the direction**.

| | |
| --- | --- |
| **1 · Interval-averaged on-policy distillation** | A training-only Pivot path exposes intermediate states *inside* one coarse Euler step, so the teacher is queried at states the student actually reaches, and the student matches the teacher's **mean velocity over a finite window** rather than an instantaneous slope. |
| **2 · Anchored endpoint matching** | A frozen four-step generator supplies reference samples; a second estimator tracks the student's own endpoint distribution. Their denoised-prediction gap becomes the pseudo-gradient, anchoring *where* the student lands — not any per-step target. |
| **3 · Gradient coordination** | A norm controller sets the effective DMD weight, and asymmetric projection removes only the component of the auxiliary gradient that opposes OPD. |

```
g~_D    = g_D − βs · min(0, g_Oᵀ g_D) / (‖g_O‖² + ε) · g_O
g_total = g_O + λ_eff · g~_D
```

The OPD direction is **never modified**. Only the auxiliary signal is trimmed,
and only where it fights back — which is why the gain survives the conflict that
a naive sum cannot.

---

## How it works

<p align="center">
  <img src="https://visualgenmi.github.io/StepBridge-Page/docs/method.webp" width="100%" alt="Top: a latent corridor whose rings mark network evaluations at 50, 4 and 2 steps. Bottom: three rails — 50-step teacher, 2-step student, frozen 4-step reference — with two-way velocity beams between student and teacher.">
</p>

**Point supervision → interval supervision.** Each coarse step contains a window
of width `w`; the target is the secant `v̄ = (x̂(α+w) − x̂(α)) / (wΔσ)` over that
whole window. As `w → 0` this recovers ordinary point-wise velocity supervision.

**Two-way queries.** The student proposes the window midpoint, the teacher
answers with its velocity there. Supervision follows the student's own states
instead of a fixed schedule.

**One clock.** Teacher, student and reference share a single σ = 1 → 0 progress,
so equal time with different step counts becomes visible rather than asserted.

---

## Pipeline

<p align="center">
  <img src="https://visualgenmi.github.io/StepBridge-Page/docs/abstract.webp" width="100%" alt="The method as a four-stage flowchart: the two-step constraint, the two teachers, StepBridge combining both signals, and gradient coordination.">
</p>

<table width="100%">
<tr>
<td width="50%" valign="top">

**Training-time only**

- the frozen 50-step teacher
- the frozen four-step generator (also initialises the student)
- the Pivot decoder that exposes intra-interval states
- two auxiliary flow estimators behind the DMD pseudo-gradient

</td>
<td width="50%" valign="top">

**Shipped**

- the two-step student, and nothing else
- same sampler, same 2 NFE, same memory
- no extra heads, no extra forward passes

</td>
</tr>
</table>

---

## Results

VBench Total at two steps, five seeds. Each row is the student's own score
before and after StepBridge — the inference budget never changes.

| Student | Two-step | + StepBridge | Δ | Gap recovered |
| --- | --- | --- | --- | --- |
| SMD | 81.02 | **83.17** | +2.15 | 66.8 % |
| DMD | 82.74 | **83.78** | +1.04 | 106 % (beats 4-step 83.72) |
| DMD2 | 83.13 | **83.31** | +0.18 | 15.9 % |
| ADV | 80.44 | **81.22** | +0.78 | 60.0 % |
| rCM | 83.51 | **84.19** | +0.68 | 76.4 % |

The pattern holds across paradigms: purely trajectory-based students (SMD, ADV,
rCM) gain the most, distribution-based students (DMD, DMD2) gain less but never
regress, and on 14B the SMD student recovers 94.3 % of its four-step gap.

## Efficiency

| | Value |
| --- | --- |
| DiT evaluations | **2** |
| Latency per video | **1.84 s** |
| Peak memory | 18.4 GB |
| 50-step teacher reference | 95.0 s |
| Speed-up | **×51** |
| Auxiliary modules at inference | **0** |

---

## Status

This repository currently holds the project documentation. Training code,
configuration files and checkpoints are being prepared for release.

While waiting, the project page carries the full method, the figures, the
ablation tables and **15 side-by-side video comparisons**:

<p align="center">
  <a href="https://visualgenmi.github.io/StepBridge-Page/"><b>visualgenmi.github.io/StepBridge-Page</b></a>
</p>

<p align="center">
  <a href="https://visualgenmi.github.io/StepBridge-Page/">
    <img src="https://visualgenmi.github.io/StepBridge-Page/docs/video-wall.webp" width="100%" alt="Six side-by-side comparisons: base two-step student on the left of each cell, StepBridge counterpart on the right">
  </a>
</p>

---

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

Questions about the method or the release? Open an issue in this repository.

<br>

<div align="center">
  <a href="https://visualgenmi.github.io/StepBridge-Page/">Project page</a> ·
  <a href="https://github.com/VisualGenMi/StepBridge-Page">Page source</a> ·
  <a href="https://github.com/VisualGenMi">Organisation</a>
  <br><br>
  <sub>Figures and videos © the paper's authors.</sub>
</div>
