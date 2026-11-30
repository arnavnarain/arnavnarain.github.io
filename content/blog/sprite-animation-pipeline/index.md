---
title: "A Novel Approach to Sprite Animation"
date: 2026-11-29
# Keep as a draft until the stroke motion capture is replaced (licence).
draft: true
tags: ["game dev", "pixel art", "animation", "motion capture", "godot"]
summary: "AI has no concept of depth, and it will draw things that shouldn't be visible in a particular frame. This pushed us to come up with a new approach to making sprite animations."
---

{{< figure src="pipeline-serve.png" alt="One frame of the serve at each stage: a motion-capture mannequin, the video model's version of our character, the 64px palette sprite, the sprite with the racket placed, and the sprite recoloured" caption="One moment of the serve through every stage: motion capture, video model, pixel sprite, racket, recolour." >}}

AI today is very good at writing code, designing systems, and working in the traditional SWE world. Recently, through one of my side projects, I've been seeing where it meets the game industry.

I'm working on many things, a lot of which won't see the light of day. One of them is a tennis game: a retro-inspired, pixelated game. It's let me push the boundaries to see how far AI can go, and AI is particularly good at drawing sprites, with tools like PixelLab.

One issue we ran into while using AI exclusively to generate the sprites was that AI has no concept of depth. It will draw things that shouldn't be visible in a particular frame. For example, when we tried to draw a forehand animation, PixelLab kept drawing the arm even when it was behind the player's back. It has no concept of things that should vanish when they're layered behind one another.

{{< figure src="arm-on-top.png" alt="Three attempts at a forehand seen from behind, where the swinging arm is drawn across the player's back in most frames" caption="Three attempts at a forehand from behind. The swinging arm keeps getting drawn on top of the body." >}}

This pushed us to come up with a new approach to making sprite animations. It ended up being a good mix of human and AI input, which is a cool area of the frontier: AI isn't 100% there yet, and the models can't one-shot this.

First, we took motion capture data. I downloaded a motion capture set that records various shots, like a forehand, a backhand, a side-to-side run, and some lower take-back groundstrokes. Then we rendered them in Godot and filmed them from two cameras.

{{< figure src="mocap-both-views.png" alt="Grid of mannequin frames for forehand, backhand and serve, each filmed from behind and from the front" caption="The same motion-capture take filmed from behind and in front: forehand, backhand, serve." >}}

This gave us a reference video, which we used as a template to apply to our characters. Using Kling 2.6 motion control, we took the rendered clips plus our character's starting image and produced a video of our character doing that motion. The cost was about 21 cents for a 3-second clip.

{{< figure src="video-model-both-views.png" alt="Grid of frames of our character on a green background performing forehand, backhand and serve, from behind and from the front" caption="What the video model produced from those clips: our character, in both views." >}}

Then we just needed a simple Python script. It sampled the videos onto the exact 64-pixel grid of the original sprite, snapped every pixel back to the character's palette, and kept hard alpha.

Finally, there was one last layer: the racket. AI couldn't easily work out how the racket should sit in each frame of the animation. So we built a small browser tool called the Racket Placer. It let me go through the animation and place the racket in a particular orientation, choosing from three perspectives: face-on, angled, or edge-on. That let me use my own human intuition to fill in the gaps AI couldn't, and that completed the animations.

{{< figure src="racket-placer.jpg" alt="The racket placer tool in a browser, showing a serve frame with a racket being positioned above the player's head, a row of animation tabs, and frame thumbnails" caption="The Racket Placer: per-frame racket placement in the browser." >}}

From there, a shader swaps colours at runtime (skin, hair, kit, and racket), so one set of frames covers every look, and no AI runs in the game itself.

{{< figure src="recolour-four-looks.png" alt="Four players in the ready stance with different skin, hair, shirt, shorts and racket colours" caption="One set of frames, four looks, recoloured at runtime." >}}

Later, I found out PixelLab's skeleton animation does accept a depth value for each joint. So I took the backhand's joints from the same motion capture, projected them through the near-player camera, and gave PixelLab each joint's position and depth. That fixed most of the occlusion: the arms now pass in front of the body and are hidden correctly. But it still wasn't what we needed. The frames came out softer and simpler than ours, the head turned to show the face mid-swing, the figure was drawn bigger than our sprite, and the far player would need its own separate generation. Even with depth, I was steering the model with a skeleton rather than handing it the motion itself.

{{< figure src="pixellab-depth-vs-shipped.png" alt="Three rows of an eight-frame backhand from behind: the shipped mocap-and-video-model version, PixelLab with per-joint depth, and PixelLab without depth" caption="Top: the shipped backhand (motion capture + video model). Middle: PixelLab re-run with per-joint depth from the motion capture; the arms are now correctly in front of the body, but the head turns and the frames are softer. Bottom: the earlier no-depth attempt, with the arm drawn over the back." >}}

{{< figure src="final-in-game.png" alt="Both players on court going through ready, forehand, backhand, serve and four run directions" caption="Final: both players through ready, strokes and runs." >}}
