---
name: h3-prompt-writing
description: Write MiniMax H3 video generation prompts for T2VA, I2VA, FL2VA, L2VA, and Ref2VA. Use when rewriting multimodal requests into H3 prompt structures, composing integrated_multimodal_description, overall_soundscape, and non_diegetic_music, aligning keyframes, or defining reference labels for images, videos, and audio.
compatibility: Portable to any agent that can read local files — no external API calls, MiniMax Hub tools, or proprietary runtime required. The agents/openai.yaml file only adds optional ChatGPT/Codex UI metadata; it does not restrict the skill to OpenAI agents.
---

# H3 Prompt Writing

## Workflow

1. Identify the input mode: T2VA, I2VA, FL2VA, L2VA, or full-reference Ref2VA.
2. For base text/keyframe modes, read `references/base-en.txt` and follow its final prompt structure.
3. For full-reference mode, read `references/ref-en.txt` and follow its six-section rewrite format.
4. Preserve the exact field names, section order, labels, and timing notation from the selected guide.
5. When the wording itself is the weak part — abstract verbs, style adjectives, camera terms, constraints that came out as "no X" — read `references/lexicon.md` (verb banks, low-yield word replacements, camera phrasing, H3 negative-word discipline, EN/中文 craft terms).

## Base Modes

- T2VA: build the full audiovisual timeline from text.
- I2VA: start from the first frame and develop forward from it.
- FL2VA: describe the continuous path between the first and last frames.
- L2VA: infer a plausible opening and converge to the supplied last frame.

Use `integrated_multimodal_description`, `overall_soundscape`, and `non_diegetic_music` in the order shown in `references/base-en.txt`.

## Full-Reference Mode

Ref2VA rewrites use `subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, and `non_diegetic_music` in that order. Reference labels stay consistent across all sections.

Read `references/ref-en.txt` for label rules, retention analysis, and complete examples.

## Output Rules

- Write rewrite sections in English; preserve dialogue, lyrics, and visible scene text in their original language.
- Describe each shot by composition, subjects, environment, actions, camera, sound, and the exact point where referenced content appears.
- Avoid plot summaries, unresolved reference labels, and timing that does not match the requested duration.
## Tips for Better Results
- Always match the total duration of the description to the requested video length (4–15 seconds).
- Keep reference labels consistent (e.g. `<Picture 1>`, `<Video 1>`, `<Audio 1>`) across every section.
- When a `<Video k>` reference is a 360° environment sweep (a full-scene equirectangular panorama rendered as a one-revolution orbit, used as a background anchor), state that it defines the surrounding environment: the camera sits at one bearing inside it, and the set dressing, lighting, and art style must match the 360° reference from that angle. Do not treat it as a motion or shot-continuity reference.
- Carry the shot note through without compressing it: keep each character's starting position at t=0, when and from which side each character enters the frame, and every action with its own time range. Never merge several actions into one summary clause — "stands up, walks over and picks up the cup" loses the timing the model needs and the audience sees a jump. Each action must start from the end state of the previous one.
- Prefer concrete visual and audio details over abstract words like "cinematic" or "beautiful".
- State camera speed explicitly and keep it slow by default: "the camera slowly pushes in with eased start and stop", "the camera gently follows alongside". Avoid "rapidly", "fast dolly", "whip pan", "quickly swings" unless the shot's stated intent requires it — very fast camera movement reads as nausea, not energy, and the audience cannot read the actor's face while the frame is rushing. One shot, one main camera move.
- Put the emotion where the lens can see it: when a beat turns on a feeling, say what the framing is (close-up on the eyes, close-up on the hand tightening on the prop) and describe the facial or hand change, instead of describing the feeling abstractly.
- When using keyframes (I2VA / FL2VA / L2VA), clearly state how the first and/or last frame connects to the timeline.
- Never write noun negatives. H3 has no negative semantics — "no second person", "no red umbrella" tend to produce the thing. Restate every constraint as a positive fact of the frame ("the street stays empty", "only one cup on the table, and it is steaming"). Category negatives ("no modern objects") are unresolvable and do nothing; name concrete objects and their positive state instead. Verb-level camera forbids ("does not pan") are lower risk, but a positive lock ("the camera stays locked on a tripod") is safer.
- Keep each action's time range, but do not rely on timestamps as cut points — H3 does not honour cut times. And do not compress the duration to fit more content: squeezing the duration degrades hard cuts into drift. Give the action the time it needs and split the shot if it does not fit.
