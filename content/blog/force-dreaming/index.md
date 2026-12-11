---
title: "Force Dreaming on an SO-101 Arm"
date: 2026-12-09
draft: false
# Unlisted work in progress: the page builds and its URL works, but it is left
# out of the Blog list, RSS, sitemap and search engines.
build:
  list: never
sitemap:
  disable: true
robotsNoIndex: true
---

## Preamble

I was at a talk recently given by [Yaru Niu](https://humanoid-touch-dream.github.io), who presented a problem with how robot policies handle touch. Most policies are trained mainly on camera images, and images don't carry force readings. So even if you give the model touch data, say from a tactile sensor, it tends to mostly ignore it or treat it as noise.

Niu's answer is **touch dreaming**. Alongside the main head that predicts actions, you add a second head that predicts future touch, k steps ahead of any given state. Having to anticipate touch pushes the model to actually learn how contact evolves, and in their paper, [Learning Versatile Humanoid Manipulation with Touch Dreaming](https://arxiv.org/abs/2604.13015), it boosted success substantially over a plain ACT baseline.

## The experiment

This gave me the idea of seeing whether I could replicate the result at a much smaller scale with my SO-101 arm. The task: grip a plastic cup without crushing it. The stretch goal: grip the cup and place it in a target region.

Doing this on the SO-101 posed an interesting challenge: the gripper has no touch sensors, so there are no force readings. I worked around this by using the load on the gripper's servo motor (the torque it needs to hold its position) to stand in for the data a touch sensor would give. In principle, that tells the policy when to stop squeezing so it doesn't crush the cup.

With that, I trained an ACT (Action Chunking Transformer) policy, which predicts a chunk of future actions (50 steps, about 1.7 s). I added a small extra head that also predicts the gripper's force over that same chunk: my version of touch dreaming, which I'll call force dreaming. The bet was that having to anticipate force would teach the policy when it's about to squeeze too hard.

### Simulation

I simulated this experiment at scale in MuJoCo to determine if it was worth trying in the real world.

{{< figure src="sim-scene.png" alt="The SO-101 in MuJoCo with the crushable cup and the target tray" caption="The sim scene: the SO-101 (MuJoCo Menagerie model), the crushable cup, and the target tray for the stretch goal." >}}

Getting a MuJoCo model of the SO-101 was easy: MuJoCo Menagerie has an open-source one. The cup was the hard part. Unlike a rigid object, a crushable cup should be springy: squeeze it a little and it springs back, squeeze it too hard and it crushes. So I built one from 16 spring-loaded wall pads, and for each episode randomised the cup's width, stiffness and crush force.

{{< figure src="cup-held-vs-crushed.png" alt="The cup held gently (left) and crushed (right)" caption="Left: the cup held gently. Right: the same grasp squeezed past its crush force; the sim turns a crushed cup red." >}}

For the force signal, I used the gripper servo's actuator force, the closest sim match to the real servo's load reading. I also added two perfect touch sensors on the jaw pads that track the true squeeze exactly. The real arm has nothing like them, but they make a useful comparison.

### The training data

To get training data, I used the standard approach of **behavior cloning from a scripted expert**: a hand-written controller performs the task in sim, and the policy learns to imitate its demonstrations. The expert uses inverse kinematics to reach the cup, then closes the gripper until the servo load rises by a set amount (about a 1–1.4 N squeeze). It grabbed the cup without crushing it 91% of the time. I kept 342 successful demos as the dataset and trained on 200 of them.

{{< figure src="scripted-expert.gif" alt="The scripted expert reaching for and grasping the cup" caption="The scripted expert grasping a cup, one of the demos the policy learns from." >}}

### The policy

The policy was LeRobot 0.4.4's ACT, trained for 60,000 steps per run on a single T4 GPU (AWS g4dn.2xlarge). Every policy sees two camera images (one fixed, one on the wrist) and the arm's joint angles, plus whatever extra input its variant adds.

I scored every run on the same 100 test episodes. Each episode is set up from a random seed that fixes the cup's width, stiffness, crush force and position, and the arm's starting pose. None of these setups were used for the training demos, and every variant faced exactly the same 100, so I can compare variants episode by episode: on this exact cup, did one policy succeed where another failed?

I compared five variants:

| Variant | Extra input | What the extra head predicts |
| --- | --- | --- |
| A, baseline | none | nothing |
| B | servo load | nothing |
| C, force dreaming | servo load | future servo load |
| D | none | future true jaw force |
| T | perfect jaw touch sensors | nothing |

B tests whether the load helps as a plain input, C is the force-dreaming idea itself, D tests the dream on its own with a perfect force target, and T stands in for an ideal touch sensor on the real gripper.

## Results

{{< svg src="success-by-variant.svg" caption="outputs/m5/runs/*/eval_100/summary.json · 100 eval episodes per run, 200 training demos, 60k steps" >}}
