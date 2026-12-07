"""Rectified-flow sigma grid and the Euler / renoise samplers.

The grid construction and the dtype behaviour mirror the training code
exactly: raw knots run uniformly from 1.0 to 0.0 (the final segment is scaled
by ``final_step_size_scale``), each knot is warped with the shift formula
``sigma = shift * t / (1 + (shift - 1) * t)`` and clamped to ``max_t``; the
initial state is ``noise * sigma_0`` computed in float64 and cast back, and
the Euler step accumulates in the working precision.
"""

import torch

MIN_T = 0.0
MAX_T = 0.999


def sigma_knots(num_steps: int, shift: float, final_step_size_scale: float = 1.0) -> list[float]:
    """Return ``num_steps + 1`` sigma knots, strictly decreasing to 0.0."""
    if num_steps < 1:
        raise ValueError(f"num_steps must be >= 1, got {num_steps}")
    fss = max(float(final_step_size_scale), 1e-4)
    base_seg = 1.0 / (num_steps - 1 + fss)
    raw = [1.0]
    for step_id in range(num_steps):
        raw.append(raw[-1] - base_seg * (fss if step_id == num_steps - 1 else 1.0))
    raw[-1] = 0.0
    knots = []
    for t in raw:
        sigma = shift * t / (1.0 + (shift - 1.0) * t)
        knots.append(min(max(sigma, MIN_T), MAX_T))
    return knots


def _velocity_call(net, x, sigma, condition):
    """One transformer forward returning the flow velocity at ``sigma``.

    The Wan transformer consumes timesteps in the [0, 1000] range, so the
    sigma value is rescaled by the training-step count (1000).
    """
    timestep = torch.full((x.shape[0],), float(sigma) * 1000.0, device=x.device, dtype=torch.float64)
    out = net(hidden_states=x, timestep=timestep, encoder_hidden_states=condition, return_dict=False)
    return out[0]


def _initial_state(noise, sigma0):
    """Scale the noise by sigma at the initial knot (float64, then cast)."""
    return (noise.to(torch.float64) * sigma0).to(noise.dtype)


def euler_sample(net, noise, knots, condition, generator=None):
    """Plain Euler roll-out over the sigma knots (the 2-step student recipe)."""
    x = _initial_state(noise, knots[0])
    for i in range(len(knots) - 1):
        v = _velocity_call(net, x, knots[i], condition)
        dt = torch.tensor(knots[i + 1] - knots[i], dtype=x.dtype, device=x.device)
        x = x + v * dt
    return x


def renoise_sample(net, noise, knots, condition, generator):
    """Euler-to-x0 + renoise roll-out used by the DMD bridge models.

    Each segment predicts x0 from the flow velocity, then re-noises the
    prediction to the next knot with fresh noise; the final segment returns
    x0 directly. eps is drawn in the working precision, matching the training
    reference implementation.
    """
    x = _initial_state(noise, knots[0])
    for i in range(len(knots) - 1):
        v = _velocity_call(net, x, knots[i], condition)
        x0 = (x.to(torch.float64) - v.to(torch.float64) * knots[i]).to(x.dtype)
        if i + 1 < len(knots) - 1:
            sigma_next = knots[i + 1]
            eps = torch.randn(x0.shape, generator=generator, device=x.device, dtype=x0.dtype)
            x = ((1.0 - sigma_next) * x0.to(torch.float64) + sigma_next * eps.to(torch.float64)).to(x.dtype)
        else:
            x = x0
    return x


SAMPLERS = {"euler": euler_sample, "renoise": renoise_sample}
