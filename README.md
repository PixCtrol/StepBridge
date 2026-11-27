# StepBridge

**Unifying Trajectory and Distribution Supervision for Efficient Two-Step Diffusion Generation**

StepBridge improves any few-step video student by pairing *on-policy trajectory distillation* (OPD)
with a frozen higher-step *endpoint anchor* (DMD), and coordinating the two gradients so they stop
fighting. It adds no inference cost: the deployed student is still a plain 2-NFE sampler with no
auxiliary modules.

Supports SMD, DMD, DMD2, ADV and rCM at 1.3B and 14B.

## Status

Code, configs and checkpoints are being prepared for release.

## Links

- **Project page** (videos, figures, tables): <https://visualgenmi.github.io/StepBridge-Page/>
- **Paper**: [StepBridge-paper.pdf](https://visualgenmi.github.io/StepBridge-Page/assets/pdf/StepBridge-paper.pdf)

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

MiLM Plus, Xiaomi Inc. &middot; School of Computer Science, Wuhan University