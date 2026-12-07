"""Minimal Wan2.1 text-to-video pipeline for StepBridge weight packages.

The pipeline is a thin, self-contained re-implementation of the sampling path
used by the training code: a diffusers ``WanTransformer3DModel`` backbone
(optionally overridden with a distilled full-weight checkpoint and/or a fused
LoRA adapter), the UMT5 text encoder, and the Wan VAE. Sampling is CFG-free
Euler (students) or renoise (DMD bridges) on the rectified-flow sigma grid.
"""

import html
import re
import types
from pathlib import Path

import torch
from diffusers.models import AutoencoderKLWan, WanTransformer3DModel
from transformers import AutoTokenizer, UMT5EncoderModel

from .schedule import SAMPLERS, sigma_knots
from .weights import fuse_lora, load_backbone

try:
    import ftfy
except ImportError:  # pragma: no cover - prompt cleaning falls back gracefully
    ftfy = None


def prompt_clean(text: str) -> str:
    """Clean text by fixing encoding issues and collapsing whitespace."""
    if ftfy is not None:
        text = ftfy.fix_text(text)
    text = html.unescape(html.unescape(text)).strip()
    return re.sub(r"\s+", " ", text).strip()


def sinusoidal_embedding_1d_wan(dim: int, position: torch.Tensor) -> torch.Tensor:
    """Sinusoidal embedding matching the original Wan implementation.

    Differs from the diffusers ``Timesteps`` module in the exponent
    (``10000 ** (-i / half)`` instead of ``-i / (half - 1)``) and in the
    [cos, sin] ordering. Backbones trained in the original Wan convention
    (the DMD / DMD2 bridges and the ADV / rCM four-step models) require this
    embedding; the base model and the SMD students use the diffusers default.
    """
    assert dim % 2 == 0, f"dim must be even, got {dim}"
    half = dim // 2
    position = position.type(torch.float64)
    sinusoid = torch.outer(
        position, torch.pow(10000, -torch.arange(half, device=position.device).to(position).div(half))
    )
    return torch.cat([torch.cos(sinusoid), torch.sin(sinusoid)], dim=1).float()


def enable_official_sinusoidal(transformer: WanTransformer3DModel) -> None:
    """Patch the timestep projection with the original Wan sinusoidal basis."""
    proj = transformer.condition_embedder.timesteps_proj
    num_channels = proj.num_channels

    def new_forward(self, timesteps):
        return sinusoidal_embedding_1d_wan(num_channels, timesteps)

    proj.forward = types.MethodType(new_forward, proj)


class WanPipeline:
    """Wan2.1 T2V inference pipeline for StepBridge students and bridges."""

    def __init__(
        self,
        base_model: str,
        *,
        device: str = "cuda",
        dtype: torch.dtype = torch.bfloat16,
    ):
        self.device = torch.device(device)
        self.dtype = dtype
        base_model = str(base_model)
        self.tokenizer = AutoTokenizer.from_pretrained(base_model, subfolder="tokenizer")
        self.text_encoder = UMT5EncoderModel.from_pretrained(
            base_model, subfolder="text_encoder", torch_dtype=dtype
        )
        # Load the transformer in its native (fp32) precision so that backbone
        # replacement and LoRA fusion happen BEFORE the bf16 cast, matching the
        # offline fusion + cast order used by the training inference path.
        self.transformer = WanTransformer3DModel.from_pretrained(base_model, subfolder="transformer")
        self.vae = AutoencoderKLWan.from_pretrained(base_model, subfolder="vae", torch_dtype=torch.float32)
        self.text_encoder.eval().requires_grad_(False)
        self.transformer.eval().requires_grad_(False)
        self.vae.eval().requires_grad_(False)

    def apply_backbone(self, backbone, *, official_sinusoidal: bool = True) -> None:
        """Replace the base transformer weights with a distilled backbone."""
        load_backbone(self.transformer, backbone)
        if official_sinusoidal:
            enable_official_sinusoidal(self.transformer)

    def apply_lora(self, lora, *, rank: int = 256, alpha: float = 256.0) -> int:
        """Fuse a StepBridge LoRA adapter into the transformer. Returns fused count."""
        return fuse_lora(self.transformer, lora, rank=rank, alpha=alpha)

    def to_device(self) -> None:
        self.transformer.to(device=self.device, dtype=self.dtype)
        self.text_encoder.to(device=self.device, dtype=self.dtype)
        self.vae.to(device=self.device, dtype=torch.float32)

    def encode_prompt(self, prompt: str) -> torch.Tensor:
        """Encode one prompt into Wan condition embeddings of shape [1, 512, 4096]."""
        text_inputs = self.tokenizer(
            [prompt_clean(prompt)],
            padding="max_length",
            max_length=512,
            truncation=True,
            add_special_tokens=True,
            return_attention_mask=True,
            return_tensors="pt",
        )
        ids, mask = text_inputs.input_ids, text_inputs.attention_mask
        seq_lens = mask.gt(0).sum(dim=1).long()
        embeds = self.text_encoder(
            ids.to(self.text_encoder.device), mask.to(self.text_encoder.device)
        ).last_hidden_state
        embeds = embeds.to(dtype=self.dtype, device=self.text_encoder.device)
        embeds = [u[:v] for u, v in zip(embeds, seq_lens)]
        embeds = torch.stack(
            [torch.cat([u, u.new_zeros(512 - u.size(0), u.size(1))]) for u in embeds], dim=0
        )
        return embeds

    def decode(self, latents: torch.Tensor) -> torch.Tensor:
        """Decode latents to a video tensor [1, 3, T, H, W] in [-1, 1]."""
        mean = (
            torch.tensor(self.vae.config.latents_mean)
            .view(1, self.vae.config.z_dim, 1, 1, 1)
            .to(latents.device, latents.dtype)
        )
        std = 1.0 / torch.tensor(self.vae.config.latents_std).view(1, self.vae.config.z_dim, 1, 1, 1).to(
            latents.device, latents.dtype
        )
        latents = latents / std + mean
        latents = latents.to(device=self.vae.device, dtype=self.vae.dtype)
        return self.vae.decode(latents, return_dict=False)[0].clip_(-1.0, 1.0)

    @torch.no_grad()
    def sample(
        self,
        prompt: str,
        *,
        steps: int,
        shift: float,
        final_step_size_scale: float = 1.0,
        sampler: str = "euler",
        seed: int = 42,
        input_shape=(16, 21, 60, 104),
    ) -> torch.Tensor:
        """Sample one video for ``prompt`` and return the decoded [1,3,T,H,W] tensor."""
        condition = self.encode_prompt(prompt)
        generator = torch.Generator(device=self.device).manual_seed(seed)
        noise = torch.randn(1, *input_shape, generator=generator, device=self.device, dtype=self.dtype)
        knots = sigma_knots(steps, shift, final_step_size_scale)
        latents = SAMPLERS[sampler](self.transformer, noise, knots, condition, generator)
        if not torch.isfinite(latents).all():
            raise RuntimeError("Non-finite inference output")
        video = self.decode(latents)
        if not torch.isfinite(video).all():
            raise RuntimeError("Non-finite decoded output")
        return video

    @property
    def transformer_module(self) -> WanTransformer3DModel:
        return self.transformer


def save_video(video: torch.Tensor, path, fps: int = 16) -> Path:
    """Save a decoded [1,3,T,H,W] video tensor (in [-1,1]) as an mp4 file."""
    import av

    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    pixels = ((video[0].detach().float().clamp(-1, 1) + 1) * 127.5).round().byte().cpu()
    container = av.open(str(path), mode="w")
    stream = container.add_stream("libx264", rate=fps)
    stream.width, stream.height = pixels.shape[-1], pixels.shape[-2]
    stream.pix_fmt = "yuv420p"
    for frame in pixels.permute(1, 2, 3, 0).numpy():
        for packet in stream.encode(av.VideoFrame.from_ndarray(frame, format="rgb24")):
            container.mux(packet)
    for packet in stream.encode():
        container.mux(packet)
    container.close()
    return path
