"""IV Multishot Take: H3 Multishot's own sampler, with the voice sample left off shots that have no spoken line.

Why: H3 Multishot carries a voice sample (voice_ref, or "Keep shot 1's voice") on EVERY shot, both as an <Audio 1>
reference item in the shot's text and as a reference block in its conditioning. On a shot with no line, H3 fills the
quiet with the voice sample's own words, garbled (IV Studio GitHub #77; real takes on 2026-12-04: three different
"nobody speaks" wordings all failed, because the voice wins over the text).

What it does: it runs H3MultishotSampler.run unchanged. While it runs, three hooks watch each shot:
  1. the shot's ref2va sections (_compose_ref2va): a shot with no <d>...</d> line gets its subject_definitions and
     retention_analysis rebuilt without the audio, and "speaking in this scene" becomes "does not speak";
  2. the text encoder (clip.tokenize): that shot's <Audio N> items are dropped;
  3. the conditioning (node_helpers.conditioning_set_values): that shot's audio reference blocks are dropped.
Shots with a line keep the voice exactly as H3 Multishot sends it. Everything else (pictures, the chain frame,
seeds, memory handling) is H3 Multishot's own code.

It depends on how H3 Multishot is written inside. Before rendering, it checks that the code it hooks is still there
and stops with a clear error if not, so it never quietly lets the voice through. Written against 2.7.2.
"""
import inspect
import re
import sys

BASE = "H3MultishotSampler"
SPEECH = re.compile(r"<d>[\s\S]*?</d>")
# The lines in H3MultishotSampler.run the hooks rely on. If an update changes any of them, the take stops.
NEEDS = (
    "_subject_defs(",
    "_compose_ref2va(_p[0], _p[1], _p[2], prompt)",
    "clip.tokenize(prompt, minimax_ref_items=items)",
    'items.extend({"type": "audio"} for _ in voice_blocks)',
    "refs.extend(voice_blocks)",
    '"minimax_refs": refs',
    "node_helpers.conditioning_set_values(",
)


def speaks(text):
    return bool(SPEECH.search(str(text or "")))


def _base():
    import nodes
    cls = nodes.NODE_CLASS_MAPPINGS.get(BASE)
    if cls is None:
        raise RuntimeError("IV Multishot Take needs the H3 Multishot node pack (H3MultishotSampler). "
                           "Install the node packs in IV Studio: Settings, Setup.")
    return cls


def check_source(run_source, module):
    """What is missing for the hooks to work: [] when everything is there."""
    missing = [s for s in NEEDS if s not in run_source]
    for name in ("_subject_defs", "_compose_ref2va"):
        if not callable(getattr(module, name, None)):
            missing.append(name)
    return missing


def quiet_defs(text):
    """subject_definitions for a shot where nobody speaks."""
    text = text.replace(" speaking in this scene.", " in this scene, and does not speak.")
    return text.replace("who also speaks in this scene.", "who also appears in this scene.")


class _State:
    def __init__(self):
        self.silent = False
        self.last_defs = None
        self.shots = 0
        self.quiet = []
        self.dropped_items = 0
        self.dropped_refs = 0


class _Clip:
    """The text encoder, passed through, except that a quiet shot's <Audio N> items are dropped."""

    def __init__(self, clip, state):
        object.__setattr__(self, "_clip", clip)
        object.__setattr__(self, "_state", state)

    def tokenize(self, text, *args, **kwargs):
        items = kwargs.get("minimax_ref_items")
        if self._state.silent and items:
            kept = [i for i in items if not (isinstance(i, dict) and i.get("type") == "audio")]
            self._state.dropped_items += len(items) - len(kept)
            kwargs["minimax_ref_items"] = kept
        return self._clip.tokenize(text, *args, **kwargs)

    def __getattr__(self, name):
        return getattr(self._clip, name)

    def __setattr__(self, name, value):
        setattr(self._clip, name, value)


def hooks(module, node_helpers, state):
    """Replacement functions for the module's _subject_defs and _compose_ref2va and for
    node_helpers.conditioning_set_values. Returns {name: (owner, original, replacement)}."""
    subject_defs = module._subject_defs
    compose = module._compose_ref2va
    set_values = node_helpers.conditioning_set_values

    def _subject_defs(*args, **kwargs):
        state.last_defs = (args, dict(kwargs))
        return subject_defs(*args, **kwargs)

    def _compose_ref2va(defs, summary, retention, body):
        state.shots += 1
        state.silent = not speaks(body)
        if not state.silent:
            return compose(defs, summary, retention, body)
        state.quiet.append(state.shots)
        args, kwargs = state.last_defs or ((0, 0, 0), {})
        args = list(args) + [0] * max(0, 3 - len(args))
        args[1] = 0
        kwargs = dict(kwargs, audio_subjects=[], return_parts=True)
        parts = subject_defs(*args, **kwargs)
        if not isinstance(parts, tuple):
            # nothing left to define (no pictures, no chain frame): the shot goes as its own text
            return body.strip()
        return compose(quiet_defs(parts[0]), parts[1], parts[2], body)

    def _conditioning_set_values(conditioning, values, *args, **kwargs):
        if state.silent and isinstance(values, dict) and "minimax_refs" in values:
            refs = values["minimax_refs"] or []
            kept = [r for r in refs if not (isinstance(r, dict) and r.get("kind") == "audio")]
            state.dropped_refs += len(refs) - len(kept)
            values = dict(values)
            if not kept:
                values.pop("minimax_refs")
                if not values:
                    return conditioning
            else:
                values["minimax_refs"] = kept
        return set_values(conditioning, values, *args, **kwargs)

    return {
        "_subject_defs": (module, subject_defs, _subject_defs),
        "_compose_ref2va": (module, compose, _compose_ref2va),
        "conditioning_set_values": (node_helpers, set_values, _conditioning_set_values),
    }


def run_quiet(base, clip, kwargs, module, node_helpers):
    """Runs base().run with the hooks in place; puts everything back afterwards."""
    state = _State()
    patches = hooks(module, node_helpers, state)
    for name, (owner, _, new) in patches.items():
        setattr(owner, name, new)
    try:
        out = base().run(clip=_Clip(clip, state), **kwargs)
    finally:
        for name, (owner, old, _) in patches.items():
            setattr(owner, name, old)
    return out, state


class IVMultishotTake:
    """H3 Multishot Sampler with the voice sample left off shots that have no spoken line (<d>...</d>)."""

    @classmethod
    def INPUT_TYPES(cls):
        # never raise here: an error in INPUT_TYPES can break ComfyUI's whole node list
        try:
            return _base().INPUT_TYPES()
        except Exception:
            return {"required": {}}

    # the same outputs as H3MultishotSampler 2.7.2 (checked again before each run)
    RETURN_TYPES = ("IMAGE", "AUDIO", "INT", "IMAGE", "AUDIO")
    RETURN_NAMES = ("master_frames", "master_audio", "shots_rendered", "first_shot_frames", "first_shot_audio")
    FUNCTION = "run"
    CATEGORY = "IV Studio"

    def run(self, clip, **kwargs):
        import node_helpers
        base = _base()
        module = sys.modules[base.__module__]
        if tuple(base.RETURN_TYPES) != self.RETURN_TYPES:
            raise RuntimeError(f"IV Multishot Take: H3 Multishot's outputs changed ({base.RETURN_TYPES}). "
                               "Update IV Studio before rendering this take.")
        missing = check_source(inspect.getsource(base.run), module)
        if missing:
            raise RuntimeError("IV Multishot Take: H3 Multishot changed inside, so the voice sample can't be kept off "
                               f"quiet shots ({', '.join(missing)} not found). Update IV Studio, or render with a line "
                               "in every shot.")
        out, state = run_quiet(base, clip, kwargs, module, node_helpers)
        if state.quiet:
            print(f"[IV Multishot] voice sample left off shot(s) {', '.join(map(str, state.quiet))} (no spoken line): "
                  f"{state.dropped_items} text item(s), {state.dropped_refs} conditioning block(s).", flush=True)
            if state.dropped_items != state.dropped_refs:
                # the text lost its <Audio N> labels but the conditioning kept the voice, or the other way round
                print("[IV Multishot] WARNING: the voice was taken off a quiet shot's text and conditioning unevenly. "
                      "H3 Multishot may have changed; check this take for stray speech.", flush=True)
        return out
