<div align="center">

<h1>
  <a href="https://visualgenmi.github.io/StepBridge-Page/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockup-dark.svg">
      <img src="assets/brand/lockup-light.svg" width="392"
           alt="StepBridge — Unifying Trajectory and Distribution Supervision for Efficient Two-Step Diffusion Generation">
    </picture>
  </a>
</h1>

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/subtitle-dark.svg">
    <img src="assets/brand/subtitle-light.svg" width="700"
         alt="Unifying Trajectory and Distribution Supervision for Efficient Two-Step Diffusion Generation">
  </picture>
</p>

<p>
  <a href="https://visualgenmi.github.io/StepBridge-Page/"><img src="https://img.shields.io/badge/PROJECT%20PAGE-Explore-2f7d4f?style=for-the-badge&labelColor=0a0f1c&logo=githubpages&logoColor=white" alt="Project page"></a>
  <a href="#-release-status"><img src="https://img.shields.io/badge/CODE-Coming%20soon-c98a3f?style=for-the-badge&labelColor=0a0f1c&logo=python&logoColor=white" alt="Code status"></a>
</p>

<p>
  <img src="https://img.shields.io/badge/inference-2%20NFE-2b6cb0?style=flat-square" alt="2 NFE">
  <img src="https://img.shields.io/badge/latency-1.84%20s%2Fvideo-285FA6?style=flat-square" alt="1.84 s per video">
  <img src="https://img.shields.io/badge/auxiliary%20modules-0-4a4a8f?style=flat-square" alt="Zero auxiliary modules">
  <img src="https://img.shields.io/badge/backbones-1.3B%20%C2%B7%2014B-6A63A8?style=flat-square" alt="1.3B and 14B">
  <img src="https://img.shields.io/badge/objectives-SMD%20%C2%B7%20DMD%20%C2%B7%20DMD2%20%C2%B7%20ADV%20%C2%B7%20rCM-c98a3f?style=flat-square" alt="Supported objectives">
</p>

<p><i>Two-step video distillation that keeps the trajectory in sight.<br>
Adds nothing at inference — the deployed student is still a plain 2-NFE sampler.</i></p>

</div>

> [!IMPORTANT]
> **The full code will be uploaded to this repository.**
> Training code, config and checkpoints are being prepared for release — the
> folder structure above is in place, and every directory states what will land
> in it. Until then, the [project page](https://visualgenmi.github.io/StepBridge-Page/)
> carries the method, the figures, the tables and 15 side-by-side comparisons.

<p align="center">
  <img src="assets/brand/banner-glow.png" width="100%" alt="StepBridge: unifying trajectory and distribution supervision for efficient two-step diffusion generation">
</p>

---

## 🧭 Table of contents

- 🎯 **[Why this exists](#-why-this-exists)** — what breaks when you ask for two steps
- 📁 **[Repository layout](#-repository-layout)** — where each part will live
- 🛠 **[Method](#-method)** — interval-averaged OPD, endpoint anchoring, gradient coordination
- 🔭 **[Pipeline](#-pipeline)** — which pieces train, which pieces ship
- 📊 **[Results](#-results)** — five students, five seeds, one budget
- ⚡ **[Efficiency](#-efficiency)** — where the 51× comes from
- 📦 **[Release status](#-release-status)** — what is here, what is coming
- 📝 **[Citation](#-citation)** — BibTeX
- 🤝 **[Contact](#-contact)** — who to ask

---

## 🎯 Why this exists

Compressing video generation into two steps leaves a student with almost no room
to recover from error. Two kinds of teachers exist, and each holds only half of
what the student needs.

<table>
<tr>
<td width="50%" valign="top">

#### ⚠️ The multi-step teacher

Knows *how* to move, but is queried **off-policy** — along a path the student
never walks, at states the student never visits. Its supervision describes a
trajectory that will not be the one deployed.

</td>
<td width="50%" valign="top">

#### ⚠️ The few-step generator

Knows *where* to land, but says nothing about the route. Matching its output
distribution gives no per-step guidance, and its own failure modes get copied
over.

</td>
</tr>
</table>

The obvious fix — add both losses — actively **hurts**. At the measured probe the
two gradients point **107.3° apart**, so the auxiliary term drags the update
against the trajectory objective:

```
naive sum   →  VBench Total 82.40 (anchor alone)  ↓  81.04
StepBridge  →                                 →  83.17
```

---

## 📁 Repository layout

The skeleton is in place and each folder carries a short README describing what
will land there, so nothing is a mystery when the code arrives.

```
StepBridge/
├── configs/            one YAML per experiment (SMD, DMD, DMD2, ADV, rCM; 1.3B and 14B)
├── stepbridge/         the importable package
│   ├── models/         DiT wrappers, the training-only Pivot decoder, the estimators
│   ├── distill/        OPD · endpoint anchoring · gradient coordination
│   ├── data/           fixed prompt set, latent cache, frame conventions
│   └── utils/          sampling, distributed helpers, logging, seeding
├── scripts/            thin entry points: train, infer, evaluate, prepare latents
├── examples/           copy-paste commands, one per workflow
├── docs/               longer notes on the method and the gradient geometry
├── assets/             brand art and the figures used by this README
└── tools/              figure / table / banner builders for the project page
```

| Folder | Filled |
| :-- | :-- |
| `assets/` | ✅ complete |
| `configs/`, `stepbridge/`, `scripts/`, `examples/`, `docs/` | ⏳ with the release |

---

## 🛠 Method

Three pieces, each answering one of those failures.

<table>
<tr>
<td width="33%" valign="top">

#### 1️⃣ Interval-averaged OPD

A training-only boundary-preserving Pivot path exposes intermediate states
*inside* one coarse Euler step, so the teacher is queried at states the student
actually reaches.

The student matches the teacher's **mean velocity over a finite window**, not an
instantaneous slope. As `w → 0` this recovers ordinary point-wise supervision.

</td>
<td width="33%" valign="top">

#### 2️⃣ Anchored endpoint matching

A frozen four-step generator supplies reference samples; a second estimator
tracks the student's own endpoint distribution. Their denoised-prediction gap
becomes the pseudo-gradient, anchoring **where** the student lands — never a
per-step target.

</td>
<td width="33%" valign="top">

#### 3️⃣ Gradient coordination

A norm controller sets the effective DMD weight; asymmetric projection removes
only the component of the auxiliary gradient that opposes OPD.

The trajectory direction is **never modified**.

</td>
</tr>
</table>

**The projection, in two lines**

```
g~_D    = g_D − βs · min(0, g_Oᵀ g_D) / (‖g_O‖² + ε) · g_O
g_total = g_O + λ_eff · g~_D
```

`g_O` is OPD, `g_D` is DMD. Only the part of `g_D` that points *backwards* along
`g_O` is removed — which is exactly why the gain survives a conflict that a plain
sum cannot.

---

## 🔭 Pipeline

<p align="center">
  <a href="assets/figures/pipeline-paper.webp">
    <img src="assets/figures/pipeline-paper.webp" width="100%"
         alt="StepBridge overview. Left: the frozen multi-step teacher queries the student-induced trajectory through the training-only Pivot path, while the frozen few-step student supplies the anchor. Right: the student is anchored by comparing the denoised predictions of a fake score network and the anchor score network.">
  </a>
</p>

<p align="center">
  <sub><b>Figure 2.</b> StepBridge combines on-policy trajectory supervision with a frozen
  higher-step endpoint anchor. The Pivot decoder, reference generator and auxiliary score
  networks are used during training; inference keeps only the two-step student.
  &nbsp;·&nbsp; click to open full size</sub>
</p>

<details>
<summary><b>What to look at, left to right</b></summary>

<br>

**Left panel — trajectory supervision.** The teacher is queried along the trajectory the
student actually walks. `Pivot` exposes the intermediate states inside one coarse Euler
interval, and the target is the teacher's **interval-averaged** velocity `v̄` over that
window rather than an instantaneous slope. `L_OPD` is assembled here.

**Right panel — endpoint anchoring.** Two score networks read the student's sample: a
*Fake* one that tracks the student's own output distribution and an *Anchor* one built
from the frozen few-step generator. Their denoised predictions differ, and that difference
`g_DMD = (x̂_0,F − x̂_0,A) / ν(y)` becomes the pseudo-gradient that fixes *where* the
student lands.

**The `Step-Bridge` strip** at the bottom left is the whole idea in one line: two strides
over a dashed chord.

</details>

<table>
<tr>
<td width="50%" valign="top">

#### 🧪 Training-time only

- 🏔 the frozen multi-step teacher
- 📐 the frozen few-step generator — which also **initialises** the student
- 🛰 the Pivot decoder that exposes intra-interval states
- 🎚 two auxiliary score networks behind the DMD pseudo-gradient

</td>
<td width="50%" valign="top">

#### 🚀 Shipped

- ✅ the two-step student, and nothing else
- ✅ same sampler, same **2 NFE**, same memory
- ✅ no extra heads, no extra forward passes
- ✅ drop-in on top of an existing student

</td>
</tr>
</table>

<br>

<p align="center">
  <img src="assets/figures/method.webp" width="100%" alt="Top: a latent corridor whose rings mark network evaluations at 50, 4 and 2 steps. Bottom: three rails — 50-step teacher, 2-step student, frozen 4-step reference — with two-way velocity beams between student and teacher">
</p>

<p align="center">
  <sub>An animated reading of the same figure on the
  <a href="https://visualgenmi.github.io/StepBridge-Page/#method">project page</a> —
  one clock, two-way queries, interval targets.</sub>
</p>

<details>
<summary><b>How the animation maps onto the paper figure</b></summary>

<br>

**Point supervision → interval supervision.** Each coarse step contains a window of width
`w`; the target is the secant `v̄ = (x̂(α+w) − x̂(α)) / (wΔσ)` across the whole window, not
a tangent at one point.

**Two-way queries.** The student proposes the window midpoint; the teacher answers with its
velocity there. Supervision follows the student's own states instead of a fixed schedule.

**One clock.** Teacher, student and reference share a single σ = 1 → 0 progress, so equal
time with different step counts becomes visible rather than asserted.

</details>

---

## 📊 Results

VBench Total at two steps, five seeds. Each row is the student's own score before
and after StepBridge — the inference budget never changes.

| Student | Two-step | + StepBridge | Δ | Gap recovered |
| :-- | --: | --: | --: | --: |
| **[SMD](https://zjwfufu.github.io/SMD-Page/)** | 81.02 | **83.17** | +2.15 | 66.8 % |
| **[DMD](https://arxiv.org/abs/2311.18828)** | 82.74 | **83.78** | +1.04 | 106 % · beats 4-step 83.72 |
| **[DMD2](https://tianweiy.github.io/dmd2/)** | 83.13 | **83.31** | +0.18 | 15.9 % |
| **[ADV](https://adaptive-video-distillation.github.io/)** | 80.44 | **81.22** | +0.78 | 60.0 % |
| **[rCM](https://research.nvidia.com/labs/dir/rcm)** | 83.51 | **84.19** | +0.68 | 76.4 % |

<p align="center">
  <img src="assets/figures/results.webp" width="100%" alt="Five delta cards for SMD, DMD, DMD2, ADV and rCM">
</p>

**Reading it**

- 🟦 purely trajectory-based students (SMD, ADV, rCM) gain the most — they were
  the ones missing a landing target;
- 🟧 distribution-based students (DMD, DMD2) gain less but never regress; DMD
  ends up above its own **four-step** reference;
- 🟪 on the 14B backbone the SMD student recovers **94.3 %** of its four-step gap.

<br>

#### 🔗 The baselines we build on

Each two-step student is taken **as released by its own authors** and only the
training loop changes, so the comparison is like-for-like.

| Method | Full name | Where |
| :-- | :-- | :-- |
| **SMD** | Simplifying and Improving On-Policy Distillation for Few-Step Diffusion | [project page](https://zjwfufu.github.io/SMD-Page/) · [code](https://github.com/zjwfufu/SMD) · [arXiv 2610.18472](https://arxiv.org/abs/2610.18472) |
| **DMD** | One-step Diffusion with Distribution Matching Distillation | [arXiv 2311.18828](https://arxiv.org/abs/2311.18828) · [code](https://github.com/tianweiy/DMD2) |
| **DMD2** | Improved Distribution Matching Distillation for Fast Image Synthesis | [project page](https://tianweiy.github.io/dmd2/) · [code](https://github.com/tianweiy/DMD2) · [arXiv 2405.14867](https://arxiv.org/abs/2405.14867) |
| **ADV** | Adaptive Video Distillation: Mitigating Oversaturation and Temporal Collapse in Few-Step Generation | [project page](https://adaptive-video-distillation.github.io/) · [code](https://github.com/yuyangyou/Adaptive-Video-Distillation) · [arXiv 2603.21864](https://arxiv.org/abs/2603.21864) |
| **rCM** | Large Scale Diffusion Distillation via Score-Regularized Continuous-Time Consistency | [project page](https://research.nvidia.com/labs/dir/rcm) · [code](https://github.com/NVlabs/rcm) · [arXiv 2510.08431](https://arxiv.org/abs/2510.08431) |

---

## ⚡ Efficiency

| | Value |
| :-- | --: |
| DiT evaluations | **2** |
| Latency per video | **1.84 s** |
| Peak memory | 18.4 GB |
| 50-step teacher reference | 95.0 s |
| Speed-up over the teacher | **×51** |
| Auxiliary modules at inference | **0** |

Nothing in the table is paid for by StepBridge: the third row is the *base*
student's footprint, unchanged.

---

## 📦 Release status

| | |
| :-- | :-- |
| 📄 Paper | in preparation — the project page carries the current write-up |
| 💻 Code | **will be uploaded to this repository** once it is packaged |
| ⚙️ Configs | uploaded together with the code |
| 🧱 Checkpoints | uploaded together with the code |

The release is one upload, not a trickle: training code, configs, and
checkpoints will all land here at the same time, so a clone at that point
reproduces the tables end to end.

Meanwhile, the project page has the full method, every figure, the ablation
tables and **15 side-by-side video comparisons**:

<p align="center">
  <a href="https://visualgenmi.github.io/StepBridge-Page/">
    <img src="assets/figures/video-wall.webp" width="100%" alt="Six side-by-side comparisons: the base two-step student on the left of each cell, its StepBridge counterpart on the right">
  </a>
</p>

<p align="center">
  <a href="https://visualgenmi.github.io/StepBridge-Page/"><b>→ visualgenmi.github.io/StepBridge-Page</b></a>
</p>

---

## 📝 Citation

```bibtex
@misc{song2026stepbridge,
  title        = {Unifying Trajectory and Distribution Supervision for Efficient Two-Step Diffusion Generation},
  author       = {Song, Zhijun and Liu, Yinbo and Zhang, Peng and Zhou, Yang and Wang, Fei and Zhou, Daiguo and Luan, Jian},
  year         = {2027},
  howpublished = {\url{https://visualgenmi.github.io/StepBridge-Page/}}
}
```

---

## 🤝 Contact

**MiLM Plus, Xiaomi Inc.** · **School of Computer Science, Wuhan University**

- 🐛 questions about the method or the release → open an [issue](https://github.com/VisualGenMi/StepBridge/issues)
- 📮 correspondence → the corresponding author listed on the [project page](https://visualgenmi.github.io/StepBridge-Page/)

<br>

<div align="center">
  <a href="https://visualgenmi.github.io/StepBridge-Page/">🌐 Project page</a> ·
  <a href="https://github.com/VisualGenMi/StepBridge-Page">🧩 Page source</a> ·
  <a href="https://github.com/VisualGenMi">🏛 Organisation</a>
  <br><br>
  <sub>Figures and videos © the paper's authors.</sub>
</div>
