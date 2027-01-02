---
title: "Force Dreaming on an SO-101 Arm"
date: 2026-12-26
draft: false
tags: ["robotics", "so-101", "imitation learning", "simulation", "mujoco", "lerobot"]
summary: "I tried to teach a robot arm to pick up a plastic cup without crushing it by having it predict force. It turned out the cup didn't need touch at all."
---

{{< demo "cup" "Watch the arm pick up the cup in 3D" >}}

[Code on GitHub](https://github.com/arnavnarain/so101-sim)

## Preamble

I was at a talk recently given by Yaru Niu, who presented a problem with how robot policies handle touch. Most policies are trained mainly on camera images, and images don’t carry force readings. So even if you give the model touch data, say from a tactile sensor, it tends to mostly ignore it or treat it as noise.

Niu’s answer is **touch dreaming**. Alongside the main head that predicts actions, you add a second head that predicts future touch, over the next k steps. The robot never uses those predictions when it runs. They only matter during training, because of what the model has to learn to get them right. Predicting touch at the next step is easy, but predicting it over the next k steps is hard (especially as k grows): the model has to work out how contact unfolds from the state it’s in. The idea is that it then does more than mimic the expert’s movements. It picks up some intuition for contact, and makes better use of touch when choosing its actions. In their paper, [Learning Versatile Humanoid Manipulation with Touch Dreaming](https://arxiv.org/abs/2604.13015), a policy trained this way beat a plain ACT baseline by a wide margin.

## The experiment

This gave me the idea of seeing whether I could replicate the result at a much smaller scale with my SO-101 arm. The task: pick up a plastic cup without crushing it, and set it down on a tray.

Doing this on the SO-101 posed an interesting challenge: the gripper has no touch sensors, so there are no force readings. I worked around this by using the load on the gripper’s servo motor (the torque it needs to hold its position) to stand in for the data a touch sensor would give. In principle, that could tell the policy when to stop squeezing so it doesn’t crush the cup.

With that, I trained an ACT (Action Chunking Transformer) policy, which predicts a chunk of future actions (50 steps, about 1.7 s). I added a small extra head that also predicts the gripper’s force over that same chunk: my version of touch dreaming, which I’ll call **force dreaming**. The bet was that having to anticipate force would teach the policy when it’s about to squeeze too hard.

{{< figure src="force-dreaming-diagram.png" alt="Camera images, joint angles and gripper force go into the ACT policy. Its action head predicts the next 50 actions, and an added force head predicts the next 50 force readings." caption="The base ACT policy in grey, and the force head I added in orange. The head is only used in training." >}}

### Simulation

I simulated this experiment at scale in MuJoCo to determine if it was worth trying in the real world.

{{< figure src="sim-scene.png" alt="The simulated SO-101 arm next to a crushable cup and a blue tray" caption="The sim scene: the SO-101 (MuJoCo Menagerie model), the crushable cup, and the target tray." >}}

Getting a MuJoCo model of the SO-101 was easy: MuJoCo Menagerie has an open-source one. The cup was the hard part. Unlike a rigid object, a crushable cup should be springy: squeeze it a little and it springs back, squeeze it too hard and it crushes. So I built one from 16 spring-loaded wall pads, and for each episode randomised the cup’s width, stiffness and crush force.

{{< figure src="cup-held-vs-crushed.png" alt="The cup held gently on the left, and crushed and shown in red on the right" caption="Left: the cup held gently. Right: the same grasp squeezed past its crush force; the sim turns a crushed cup red." >}}

The trick was getting the difficulty right. I wanted a cup that was hard enough to grab without squishing that touch was actually worth something, so the model couldn’t get by on just copying the actions. But it couldn’t be so hard that there was no way to learn it from the servo’s torque, which is a pretty dull stand-in for a real touch sensor.

For the force signal, I used the gripper servo’s actuator force, the closest sim match to the real servo’s load reading. I also added two perfect touch sensors on the jaw pads that track the true squeeze exactly. The real arm has nothing like them, but they make a useful comparison.

### The training data

To get training data, I used the standard approach of behavior cloning from a scripted expert: a hand-written controller performs the task in sim, and the policy learns to imitate its demonstrations. The expert uses inverse kinematics to reach the cup, then closes the gripper at a steady speed until the perfect touch sensors read about 0.5 N. So in these demos, touch is literally what tells the gripper when to stop. It worked 94% of the time on cups it could reach. I kept 342 successful demos as the dataset and trained on 200 of them.

### The policies

The policy was LeRobot 0.4.4’s ACT, trained for 60,000 steps per run. Every policy sees two camera images (one fixed, one on the wrist) and the arm’s joint angles, plus whatever extra input its variant adds:

| Variant | Extra input | What the extra head predicts |
| --- | --- | --- |
| Baseline (no touch) | none | nothing |
| Perfect touch | perfect jaw touch sensors | nothing |
| Force dreaming | servo load | future servo load |

I scored every policy in a comparison on exactly the same test cups, none of which were used for the training demos.

## Results

I went through a lot of iterations of this idea, mostly throwing things at the wall to see what stuck. My earliest runs, including my first tries at force dreaming, learned from an older set of demos, where the gripper crept closed very slowly. None of them clearly beat the baseline, and force dreaming did much worse: it succeeded 39% of the time, against an average of 67% for the baseline. Everything below comes from after I redid the demos.

Next, I wanted to know if touch could help at all, so I gave the policy perfect touch and compared it with no touch:

| Policy | Success on 100 cups |
| --- | --- |
| Baseline (no touch) | 57% |
| Perfect touch | 63% |

That’s not much of a difference. I trained each of these once, and I’ve seen the same policy move by 12 points just from being retrained. So even perfect touch never clearly helped.

This left me with two possibilities:

- **A: the model doesn’t know how to use touch.** I don’t think this is the case, because when I swapped in the wrong touch reading, its gripper movements changed. So it’s definitely using touch.
- **B: the model doesn’t need touch.** I wrote a simple scripted gripper that knew the cup’s width, felt nothing, and just closed a bit past it. It worked 98.5% of the time, compared to 98% for one that used touch. So the task can probably be done without feeling anything.

The policies still failed around 40% of the time, mostly due to aim. More than half of the failures were the gripper missing the cup by over a centimeter, and touch can’t fix that.

With so little for touch to do, I didn’t rerun force dreaming on the new demos.

## Why it failed, probably

The original paper had a robot doing things like fitting a block into a slot with 3.5 mm of clearance, and it had over 1,000 noisy touch readings per hand. That’s incredibly complicated data to give a robot, especially one trained by imitation learning. The robot can end up ignoring it, because it’s such complex, rich information that the neural net can’t immediately connect it to the state it’s in. So predicting touch gave their model a reason to actually learn what those readings meant.

In my case, I think the task was doomed from the beginning. Because I eventually wanted to try this in the real world, it had to be something I could do on a budget of a few hundred dollars. Picking up a cup was simple enough, and because I was using the servo’s torque as the touch reading, touch was only ever going to be one simple number, which doesn’t take much to figure out.

The task was also just too easy with a camera. When I was setting up the simulation, I focused a lot on making the cup tricky, but I think there was a fundamental flaw that I missed. The robot can see how wide the cup is, and it can see how much the cup is being squeezed. From that alone, it can learn roughly the right amount to grab it.

So dreaming was just overkill. Instead of helping, it gave the model a second job, which I think just added noise to the main one: learning the actions.

In hindsight, I’d probably start with the scripted gripper. It took no training at all, and it would have told me the cup didn’t need touch before I trained a single policy.
