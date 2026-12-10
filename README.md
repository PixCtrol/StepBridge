<div align="center">

<h1>
  <a href="https://pixctrol.github.io/StepBridge/">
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
  <a href="https://pixctrol.github.io/StepBridge/"><img src="https://img.shields.io/badge/PROJECT%20PAGE-Explore-2f7d4f?style=for-the-badge&labelColor=0a0f1c&logo=githubpages&logoColor=white" alt="Project page"></a>
  <a href="#-release-status"><img src="https://img.shields.io/badge/INFERENCE-Released-2f7d4f?style=for-the-badge&labelColor=0a0f1c&logo=python&logoColor=white" alt="Inference code released"></a>
  <a href="https://huggingface.co/VisualGenMi/StepBridge-2step-LoRA"><img src="https://img.shields.io/badge/WEIGHTS-HuggingFace-c98a3f?style=for-the-badge&labelColor=0a0f1c&logo=huggingface&logoColor=white" alt="Weights on Hugging Face"></a>
  <a href="https://arxiv.org/abs/2612.12794"><img src="https://img.shields.io/badge/PAPER-arXiv%202612.12794-b31b1b?style=for-the-badge&labelColor=0a0f1c&logo=arxiv&logoColor=white" alt="Paper on arXiv"></a>
</p>

<p>
  <img src="https://img.shields.io/badge/inference-2%20NFE-2b6cb0?style=flat-square" alt="2 NFE">
  <img src="https://img.shields.io/badge/latency-1.84%20s%2Fvideo-285FA6?style=flat-square" alt="1.84 s per video">
  <img src="https://img.shields.io/badge/auxiliary%20modules-0-4a4a8f?style=flat-square" alt="Zero auxiliary modules">
  <img src="https://img.shields.io/badge/backbones-1.3B%20%C2%B7%2014B-6A63A8?style=flat-square" alt="1.3B and 14B backbones">
  <img src="https://img.shields.io/badge/objectives-SMD%20%C2%B7%20DMD%20%C2%B7%20DMD2%20%C2%B7%20ADV%20%C2%B7%20rCM-c98a3f?style=flat-square" alt="Supported objectives">
</p>

<p><i>Two-step video distillation that keeps the trajectory in sight.<br>
Nothing is added at inference — the deployed student is still a plain 2-NFE sampler.</i></p>

</div>

<p align="center">
  <img src="assets/brand/banner-glow.png" width="100%" alt="StepBridge: unifying trajectory and distribution supervision for efficient two-step diffusion generation">
</p>

---

## 🔥 News

- **[2026-12]** **[Paper on arXiv](https://arxiv.org/abs/2612.12794)** — arXiv:2612.12794, cs.CV.
- **[2026-12]** Inference code and 2-step LoRA / 4-step bridge checkpoints released.
- **[upcoming]** Training code and configs.

---

## ✅ TODO

- [x] Release inference code
- [x] Release paper (arXiv)
- [x] Release model checkpoints
- [ ] Release training code

---

## 🧭 Table of contents

- 🔥 **[News](#-news)** — latest updates
- ✅ **[TODO](#-todo)** — release checklist
- 🎯 **[Why this exists](#-why-this-exists)** — why two steps are hard, and why adding both losses fails
- 🚀 **[Quickstart](#-quickstart)** — install, pick a weight, generate
- 🧱 **[Weights](#-weights)** — seven two-step students, three four-step bridges
- 📁 **[Repository layout](#-repository-layout)** — what ships today
- 🛠 **[Method](#-method)** — interval-averaged OPD, endpoint anchoring, gradient coordination
- 🔭 **[Pipeline](#-pipeline)** — what trains, what ships
- 📊 **[Results](#-results)** — five students, five seeds, one budget
- ⚡ **[Efficiency](#-efficiency)** — where the 51× comes from
- 📦 **[Release status](#-release-status)** — what is here, what is coming
- 📜 **[License](#-license)** — non-commercial use
- 📝 **[Citation](#-citation)** — BibTeX
- 🤝 **[Contact](#-contact)** — who to ask

---

## 🎯 Why this exists

Two steps leave a student almost no room to recover from error. Two kinds of
teacher are available, and each one supplies only half of what the student needs.

<table>
<tr>
<td width="50%" valign="top">

#### ⚠️ The multi-step teacher

Knows **how** to move, but is queried *off-policy* — along a path the student
never walks, at states the student never visits. Its supervision describes a
trajectory that is not the one being deployed.

</td>
<td width="50%" valign="top">

#### ⚠️ The few-step generator

Knows **where** to land, but says nothing about the route. Matching its output
distribution gives no per-step guidance, and its failure modes are copied over
along with its strengths.

</td>
</tr>
</table>

The obvious fix — simply adding the two losses — makes things worse. At the probe
we measured, the two gradients sit **107.3° apart**, so the auxiliary term pulls
the update away from the trajectory objective:

| Objective | VBench Total |
| :-- | --: |
| Anchor term alone | 82.40 |
| Naive sum of both terms | 81.04 ↓ |
| **StepBridge**, coordinated | **83.17** |

---

## 🚀 Quickstart

```bash
pip install -r requirements.txt

# Two-step SMD student on Wan2.1-1.3B (base model and weights download automatically):
python infer.py --weights VisualGenMi/StepBridge-2step-LoRA --model smd-wan2.1-1.3b-2step \
    --prompt "A red kite flying over a green field." --output out.mp4
```

`--weights` takes a HuggingFace repo id or a local directory, and `--model`
selects the weight inside it. Every weight directory carries a
`stepbridge_config.json`, so the sampler (Euler or renoise), the step count, the
shift and the backbone convention are all picked up automatically. Prompt files,
seeds and resolution overrides are documented in [`examples/`](examples/README.md).

All released weights sample CFG-free on the rectified-flow grid (shift 5.0) and
produce 81-frame 480×832 videos at 16 fps. The two-step students fuse a rank-256
LoRA into the backbone in float32 at load time: no auxiliary modules and no extra
forward passes at inference.

> [!NOTE]
> **Bit-exactness.** The released pipeline reproduces its reference latents exactly (max abs diff 0.0) for every released weight — verify with [`tools/compare_with_training.py`](tools/compare_with_training.py).

---

## 🧱 Weights

### Two-step students — [VisualGenMi/StepBridge-2step-LoRA](https://huggingface.co/VisualGenMi/StepBridge-2step-LoRA)

| Weight | Student | Fuses onto | Size |
| :-- | :-- | :-- | --: |
| `smd-wan2.1-1.3b-2step` | [SMD](https://github.com/zjwfufu/SMD) | plain [Wan2.1-T2V-1.3B](https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers) base | 0.7 GB |
| `smd-wan2.1-14b-2step` | [SMD](https://github.com/zjwfufu/SMD) | plain [Wan2.1-T2V-14B](https://huggingface.co/Wan-AI/Wan2.1-T2V-14B-Diffusers) base | 2.3 GB |
| `dmd-wan2.1-1.3b-2step` | [DMD](https://arxiv.org/abs/2311.18828) | `dmd-wan2.1-1.3b-4step` bridge (auto-downloaded) | 0.7 GB |
| `dmd-wan2.1-14b-2step` | [DMD](https://arxiv.org/abs/2311.18828) | `dmd-wan2.1-14b-4step` bridge (auto-downloaded) | 2.3 GB |
| `dmd2-wan2.1-1.3b-2step` | [DMD2](https://tianweiy.github.io/dmd2/) | `dmd2-wan2.1-1.3b-4step` bridge (auto-downloaded) | 0.7 GB |
| `adv-wan2.1-1.3b-2step` | [ADV](https://adaptive-video-distillation.github.io/) | ADV official four-step generator, converted (see below) | 0.7 GB |
| `rcm-wan2.1-1.3b-2step` | [rCM](https://research.nvidia.com/labs/dir/rcm) | rCM official four-step checkpoint, converted (see below) | 0.7 GB |

The SMD students ship the SMD four-step initialisation merged into their LoRA
parameters, so they fuse onto the plain base model directly. The DMD and DMD2
students are LoRAs **relative to their four-step bridge backbones**: fusing them
onto the plain base would silently mix two weight sets, so the config prevents it
by pointing at the bridge repo. The ADV and rCM students are adapters relative to
the official checkpoints released by their authors, which we do not redistribute:

* ADV generator — [adaptive-video-distillation/ADV](https://huggingface.co/adaptive-video-distillation/ADV)
  (`model.pt`) → `python tools/convert_backbone.py --format adv --src model.pt --out adv_generator_4step_bf16.safetensors`
* rCM checkpoint — [worstcoder/Wan](https://huggingface.co/worstcoder/Wan)
  (`rCM_Wan2.1_T2V_1.3B_480p.pt`) → `python tools/convert_backbone.py --format rcm --src rCM_Wan2.1_T2V_1.3B_480p.pt --out rcm_wan2.1_1.3b_4step_bf16.safetensors`

Pass the converted file with `--backbone`. The SMD four-step LoRAs that the
students start from are hosted at
[zjwfufu/SMD-Wan2.1-1.3B](https://huggingface.co/zjwfufu/SMD-Wan2.1-1.3B) and
[zjwfufu/SMD-Wan2.1-14B](https://huggingface.co/zjwfufu/SMD-Wan2.1-14B); they are
already merged into our adapters and are **not** needed at inference.

### Four-step bridges — [VisualGenMi/StepBridge-4step-bridge](https://huggingface.co/VisualGenMi/StepBridge-4step-bridge)

Standalone few-step generators, and the fusion backbones used above.

| Weight | Method | Sampler | Size |
| :-- | :-- | :-- | --: |
| `dmd-wan2.1-1.3b-4step` | DMD | renoise | 5.5 GB |
| `dmd-wan2.1-14b-4step` | DMD | renoise | 54 GB (2 shards) |
| `dmd2-wan2.1-1.3b-4step` | DMD2 | euler | 2.8 GB |

The DMD bridges need the renoise sampler (plain Euler turns outputs cartoonish)
and the original-Wan sinusoidal timestep embedding; both are set from the config
automatically. The 14B bridge exceeds the Hub's 50 GB per-file limit, so it ships
as two fp32 shards (`model-0000X-of-00002.safetensors` plus
`model.safetensors.index.json`). Usage is unchanged: the loader merges the shards
through the index.

---

## 📁 Repository layout

The inference release is complete. The training-side folders carry a short README
describing what will land in them.

```
StepBridge/
├── stepbridge/         the importable inference package
│   ├── pipeline.py     WanPipeline: assembly, fusion, sampling, decode
│   ├── schedule.py     rectified-flow grid · Euler and renoise samplers
│   ├── weights.py      key conversion · backbone loading · LoRA fusion
│   └── config.py       stepbridge_config.json resolution
├── infer.py            CLI: one prompt, or a prompt file, to mp4
├── tools/              backbone conversion · bit-comparison harness
├── examples/           copy-paste commands, one per workflow
├── configs/            one YAML per experiment — with the training release
├── scripts/            training entry points — with the training release
├── docs/               longer notes on the method — with the training release
└── assets/             brand art and the figures used by this README
```

---

## 🛠 Method

Three pieces, one for each failure above.

<table>
<tr>
<td width="33%" valign="top">

#### 1️⃣ Interval-averaged OPD

A training-only, boundary-preserving Pivot path exposes intermediate states
*inside* one coarse Euler step, so the teacher is queried at states the student
actually reaches.

The student matches the teacher's **mean velocity over a finite window**, not an
instantaneous slope. As `w → 0`, this recovers ordinary point-wise supervision.

</td>
<td width="33%" valign="top">

#### 2️⃣ Anchored endpoint matching

A frozen four-step generator supplies reference samples, and a second estimator
tracks the student's own endpoint distribution. The gap between their denoised
predictions becomes the pseudo-gradient, anchoring **where** the student lands —
never a per-step target.

</td>
<td width="33%" valign="top">

#### 3️⃣ Gradient coordination

A norm controller sets the effective DMD weight, and asymmetric projection removes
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

Here `g_O` is OPD and `g_D` is DMD. Only the part of `g_D` that points *backwards*
along `g_O` is removed — which is exactly why the gain survives a conflict that a
plain sum cannot.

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

**Left panel — trajectory supervision.** The teacher is queried along the trajectory
the student actually walks. `Pivot` exposes the intermediate states inside one coarse
Euler interval, and the target is the teacher's **interval-averaged** velocity `v̄`
over that window rather than an instantaneous slope. `L_OPD` is assembled here.

**Right panel — endpoint anchoring.** Two score networks read the student's sample: a
*Fake* one that tracks the student's own output distribution, and an *Anchor* one built
from the frozen few-step generator. Their denoised predictions differ, and that
difference `g_DMD = (x̂_0,F − x̂_0,A) / ν(y)` becomes the pseudo-gradient that fixes
*where* the student lands.

**The `Step-Bridge` strip** at the bottom left is the whole idea in one line: two
strides over a dashed chord.

</details>

---

## 📊 Results

VBench Total at two steps over five seeds. Each row is the student's own score
before and after StepBridge; the inference budget never changes.

| Student | Two-step | + StepBridge | Δ | Gap recovered |
| :-- | --: | --: | --: | :-- |
| **[SMD](https://zjwfufu.github.io/SMD-Page/)** | 81.02 | **83.17** | +2.15 | 66.8 % |
| **[DMD](https://arxiv.org/abs/2311.18828)** | 82.74 | **83.78** | +1.04 | 106 % · beats 4-step 83.72 |
| **[DMD2](https://tianweiy.github.io/dmd2/)** | 83.13 | **83.31** | +0.18 | 15.9 % |
| **[ADV](https://adaptive-video-distillation.github.io/)** | 80.44 | **81.22** | +0.78 | 60.0 % |
| **[rCM](https://research.nvidia.com/labs/dir/rcm)** | 83.51 | **84.19** | +0.68 | 76.4 % |

Each two-step student is taken **as released by its own authors**, and only the
training loop changes, so the comparison stays like-for-like.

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

None of these numbers is paid for by StepBridge. The memory figure is the *base*
student's footprint, unchanged.

---

## 📦 Release status

| | |
| :-- | :-- |
| 📄 Paper | **released** — [arXiv 2612.12794](https://arxiv.org/abs/2612.12794) · [project page](https://pixctrol.github.io/StepBridge/) |
| 💻 Inference code | **released** — `stepbridge/`, `infer.py`, `tools/` |
| 🧱 Checkpoints | **released** — [2-step LoRAs](https://huggingface.co/VisualGenMi/StepBridge-2step-LoRA) · [4-step bridges](https://huggingface.co/VisualGenMi/StepBridge-4step-bridge) |
| ⚙️ Training code and configs | with the training release |

The inference release reproduces the training pipeline bit-exactly on the released
latents. The training release will follow as a single upload — training code and
configs landing together — so that a clone at that point reproduces the training
runs end to end. Scoring uses the public [VBench](https://github.com/Vchitect/VBench) pipeline as-is.

<br>

<p align="center">
  <img src="assets/figures/figure1.webp" width="100%" alt="Qualitative comparison of two-step video generation across SMD, DMD and DMD2; each pair shows the base student and its StepBridge-enhanced counterpart under matched prompts and initial noise">
</p>

<p align="center">
  <sub><b>Figure 1.</b> Qualitative comparison of two-step video generation across
  SMD, DMD and DMD2. Each pair shows the base student and its StepBridge-enhanced
  counterpart under matched prompts and initial noise.</sub>
</p>

---

## 📜 License

Code, checkpoints and materials are released under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): **non-commercial use only**, with attribution, and derivatives under the same license. For commercial licensing, see [Contact](#-contact). Third-party components (the Wan2.1 base models; the SMD, DMD, DMD2, ADV and rCM checkpoints and code) remain under their original licenses. The full text, including the third-party notices, is in [LICENSE](LICENSE).

---

## 📝 Citation

```bibtex
@misc{song2026stepbridge,
  title        = {Unifying Trajectory and Distribution Supervision for Efficient Two-Step Diffusion Generation},
  author       = {Song, Zhijun and Liu, Yinbo and Zhang, Peng and Zhou, Yang and Wang, Fei and Zhou, Daiguo and Luan, Jian},
  year         = {2027},
  eprint       = {2612.12794},
  archivePrefix = {arXiv},
  primaryClass = {cs.CV},
  howpublished = {\url{https://pixctrol.github.io/StepBridge/}}
}
```

---

## 🤝 Contact

**MiLM Plus, Xiaomi Inc.** · **School of Computer Science, Wuhan University**

- 🐛 Questions about the method or the release → open an [issue](https://github.com/PixCtrol/StepBridge/issues)
- 📮 Correspondence → the corresponding author listed on the [project page](https://pixctrol.github.io/StepBridge/)

<br>

<div align="center">
  <a href="https://pixctrol.github.io/StepBridge/">🌐 Project page</a> ·
  <a href="https://github.com/PixCtrol/StepBridge">🧩 Page source</a> ·
  <a href="https://github.com/PixCtrol">🏛 Organisation</a>
  <br><br>
  <sub>Figures and videos © the paper's authors.</sub>
</div>
