"""IV Multishot Take's hooks (resources/comfy-nodes/ComfyUI-IV-Studio/quiet_shots.py), without ComfyUI or a GPU.

A stand-in sampler repeats the per-shot steps of H3MultishotSampler.run that carry the voice (the <Audio N> items
given to the text encoder, the ref2va sections, the conditioning refs), calling the module's functions the way the
real one does, so the hooks see what they would see in a real take.

With H3_MULTISHOT_DIR set to an installed comfyui-h3-multishot folder, it also uses that pack's real _subject_defs and
_compose_ref2va and checks that the real run() still has every line the hooks rely on.

  python test/quiet_shots_test.py
"""
import importlib.util
import os
import sys
import types

here = os.path.dirname(os.path.abspath(__file__))
pack = os.path.join(here, "..", "resources", "comfy-nodes", "ComfyUI-IV-Studio")
spec = importlib.util.spec_from_file_location("quiet_shots", os.path.join(pack, "quiet_shots.py"))
qs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qs)

passed = 0


def ok(name, cond, detail=""):
    global passed
    if not cond:
        raise AssertionError(f"FAIL {name} {detail}")
    passed += 1
    print(f"ok  {name}")


# ---------- the module whose functions the sampler calls ----------
real = None
real_dir = os.environ.get("H3_MULTISHOT_DIR")
if real_dir and os.path.isfile(os.path.join(real_dir, "h3_multishot_utils.py")):
    s = importlib.util.spec_from_file_location("h3_multishot_utils_real", os.path.join(real_dir, "h3_multishot_utils.py"))
    real = importlib.util.module_from_spec(s)
    s.loader.exec_module(real)

if real is not None:
    module = real
else:
    module = types.SimpleNamespace()

    def _subject_defs(n_image, n_audio, n_video, speaker="the person", image_subjects=None, return_parts=False,
                      n_chain=0, audio_subjects=None):
        if not (n_image or n_audio or n_video):
            return ""
        d = "subject_definitions:\n<Subject 1> is %s speaking in this scene." % speaker
        d += "".join("\n<Picture %d> shows <Subject 1>." % (k + 1) for k in range(n_image))
        d += "".join("\n<Audio %d> is <Subject 1>'s voice." % (k + 1) for k in range(n_audio))
        return (d, "summary: one take", "retention_analysis:\n" + "".join(
            "<Audio %d>: fully_preserved\n" % (k + 1) for k in range(n_audio)))

    def _compose_ref2va(defs, summary, retention, body):
        return "\n\n".join([defs, summary, retention, "detailed_description:\n" + body.strip(), "non_diegetic_music: N/A"])

    module._subject_defs = _subject_defs
    module._compose_ref2va = _compose_ref2va


class NodeHelpers:
    @staticmethod
    def conditioning_set_values(cond, values):
        return cond + [dict(values)]


node_helpers = types.SimpleNamespace(conditioning_set_values=NodeHelpers.conditioning_set_values)


class Clip:
    def __init__(self):
        self.seen = []
        self.patcher = "the patcher"

    def tokenize(self, text, minimax_ref_items=None, images=None):
        self.seen.append({"text": text, "items": minimax_ref_items, "images": images})
        return {"text": text}

    def encode_from_tokens_scheduled(self, tokens):
        return []


VOICE = {"kind": "audio", "ref_audio_t": 9, "audio_latent": "the voice"}
PICTURE = {"kind": "image", "image_latent": "the face"}


class Sampler:
    """The per-shot voice steps of H3MultishotSampler.run 2.7.2, in its order."""
    conds = []

    def run(self, clip, script, voice_ref=None, pictures=0, self_anchor_voice=False, **_):
        shots = [b.strip() for b in script.split("\n---\n")]
        voice_blocks = [VOICE] if voice_ref is not None else []
        ref_image_blocks = [PICTURE] * pictures
        ref_image_items = [{"type": "image"}] * pictures
        Sampler.conds = []
        for si, prompt in enumerate(shots):
            images = ["chain frame"] if si > 0 else []
            if voice_blocks or ref_image_blocks:
                items = list(ref_image_items)
                items.extend({"type": "image", "data": im} for im in images)
                items.extend({"type": "audio"} for _ in voice_blocks)
                _p = module._subject_defs(sum(1 for i in items if i["type"] == "image"),
                                          sum(1 for i in items if i["type"] == "audio"), 0,
                                          image_subjects=None, return_parts=True, n_chain=len(images),
                                          audio_subjects=[1] * len(voice_blocks))
                if isinstance(_p, tuple):
                    prompt = module._compose_ref2va(_p[0], _p[1], _p[2], prompt)
                tokens = clip.tokenize(prompt, minimax_ref_items=items)
            else:
                tokens = clip.tokenize(prompt, images=images)
            cond = clip.encode_from_tokens_scheduled(tokens)
            refs = list(ref_image_blocks)
            refs.extend(voice_blocks)
            if refs:
                cond = node_helpers.conditioning_set_values(cond, {"minimax_refs": refs})
            Sampler.conds.append(cond)
            if si == 0 and self_anchor_voice and not voice_blocks:
                voice_blocks.append({"kind": "audio", "ref_audio_t": 5, "audio_latent": "shot 1's voice"})
        return ("frames", "audio", len(shots), "f1", "a1")


def take(script, **kw):
    clip = Clip()
    out, state = qs.run_quiet(Sampler, clip, dict(script=script, **kw), module, node_helpers)
    return clip, out, state


SPOKEN = "t3ss4 turns and says: <d>[English] I nearly missed the morning boat again.</d>"
QUIET = "t3ss4 sets the mug down and watches the boats, her lips pressed shut. Rain on the glass."
SCRIPT = SPOKEN + "\n---\n" + QUIET + "\n---\n" + "She smiles and says: <d>[English] Not today.</d>"

print("using", "the installed H3 Multishot pack's own text functions" if real else "stand-in text functions")

clip, out, state = take(SCRIPT, voice_ref="voice")
ok("the sampler's own result comes back unchanged", out == ("frames", "audio", 3, "f1", "a1"))
ok("only the shot with no line is quiet", state.quiet == [2], str(state.quiet))
ok("shots with a line keep the voice in the text", all(any(i["type"] == "audio" for i in clip.seen[k]["items"]) for k in (0, 2)))
ok("the quiet shot's text has no <Audio> item", not any(i["type"] == "audio" for i in clip.seen[1]["items"]))
ok("the quiet shot keeps its chain frame", any(i["type"] == "image" for i in clip.seen[1]["items"]))
ok("shots with a line keep the voice in the conditioning", all(VOICE in Sampler.conds[k][-1]["minimax_refs"] for k in (0, 2)))
quiet_cond = Sampler.conds[1]
ok("the quiet shot's conditioning has no voice", all(VOICE not in c.get("minimax_refs", []) for c in quiet_cond))
ok("the quiet shot's ref2va sections name no audio", "<Audio" not in clip.seen[1]["text"], clip.seen[1]["text"][:300])
ok("the quiet shot is told its subject does not speak", "does not speak" in clip.seen[1]["text"] and "speaking in this scene" not in clip.seen[1]["text"])
ok("shots with a line still name the voice", "<Audio 1>" in clip.seen[0]["text"] or real is not None)
ok("the counts match: one item and one block left off", (state.dropped_items, state.dropped_refs) == (1, 1))
ok("everything is put back afterwards", module._compose_ref2va.__name__ == "_compose_ref2va" and module._subject_defs.__qualname__.endswith("_subject_defs") and node_helpers.conditioning_set_values is NodeHelpers.conditioning_set_values)
try:
    class Broken(Sampler):
        def run(self, **kw):
            raise RuntimeError("out of memory")
    qs.run_quiet(Broken, Clip(), dict(script=SCRIPT, voice_ref="v"), module, node_helpers)
except RuntimeError:
    pass
ok("after a failed run the module's functions are the originals", node_helpers.conditioning_set_values is NodeHelpers.conditioning_set_values and "hooks" not in getattr(module._compose_ref2va, "__qualname__", ""))

# shot 1 quiet with no pictures: nothing left to reference, so it goes as its own text with no refs at all
clip, out, state = take(QUIET + "\n---\n" + SPOKEN, voice_ref="voice")
ok("a quiet first shot with nothing else to reference goes as plain text", clip.seen[0]["text"] == QUIET and clip.seen[0]["items"] == [])
ok("...and with no reference blocks", Sampler.conds[0] == [])
ok("...while shot 2 keeps the voice", VOICE in Sampler.conds[1][-1]["minimax_refs"])

# with a face picture: the quiet shot keeps the picture, loses only the voice
clip, out, state = take(SCRIPT, voice_ref="voice", pictures=1)
ok("with a picture, the quiet shot keeps it", PICTURE in Sampler.conds[1][-1]["minimax_refs"] and VOICE not in Sampler.conds[1][-1]["minimax_refs"])

# Keep shot 1's voice: no file, the voice joins after shot 1
clip, out, state = take(SPOKEN + "\n---\n" + QUIET + "\n---\n" + SPOKEN, self_anchor_voice=True)
ok("Keep shot 1's voice: the quiet shot 2 loses it, shot 3 has it", "shot 1's voice" in str(Sampler.conds[2]) and "shot 1's voice" not in str(Sampler.conds[1]))

# no voice at all: nothing changes
clip, out, state = take(SCRIPT, pictures=1)
ok("no voice: the quiet shot's references are untouched", Sampler.conds[1][-1]["minimax_refs"] == [PICTURE] and state.dropped_refs == 0)

# every shot has a line: nothing changes
clip, out, state = take(SPOKEN + "\n---\n" + SPOKEN, voice_ref="voice")
ok("every shot with a line: nothing is left off", state.quiet == [] and state.dropped_items == 0)

# the check before a run
src = "\n".join(qs.NEEDS)
ok("the source check passes when every hooked line is there", qs.check_source(src, module) == [])
ok("the source check names what is missing", qs.check_source(src.replace("refs.extend(voice_blocks)", ""), module) == ["refs.extend(voice_blocks)"])
ok("quiet wording", qs.quiet_defs("<Subject 1> is the person speaking in this scene.") == "<Subject 1> is the person in this scene, and does not speak.")
ok("a line is a <d> tag", qs.speaks(SPOKEN) and not qs.speaks(QUIET) and not qs.speaks(""))

if real is not None:
    clip, _, _ = take(SCRIPT, voice_ref="voice")
    print("--- the quiet shot as the installed pack would send it ---")
    print(clip.seen[1]["text"])
    print("---")
    import inspect
    ok("the installed H3 Multishot run() has every line the hooks rely on", qs.check_source(inspect.getsource(real.H3MultishotSampler.run), real) == [])
    ok("its outputs are the ones IV Multishot Take declares", tuple(real.H3MultishotSampler.RETURN_TYPES) == qs.IVMultishotTake.RETURN_TYPES)

print(f"\n{passed} passed")
